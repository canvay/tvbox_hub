import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { setDefaultMembers } from "../src/profiles/membership.js";
import { parseLiveTxt, serializeLiveTxt } from "@tvbox-hub/shared";
import type { LiveGroup } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

async function makeApp() {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig });
  const login = await app.request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "secret123" }),
    headers: { "Content-Type": "application/json" },
  });
  const cookie = `${SESSION_COOKIE}=${login.headers.get("set-cookie")!.split(";")[0]!.split("=").slice(1).join("=")}`;
  const req = (path: string, init?: RequestInit) =>
    app.request(path, {
      ...init,
      headers: { "Content-Type": "application/json", Cookie: cookie, ...init?.headers },
    });
  return { req, appDb };
}

const SAMPLE_TXT = `央视频道,#genre#
CCTV-1,http://a.example.com/cctv1.m3u8
CCTV-1,http://b.example.com/cctv1.m3u8
CCTV-5,http://c.example.com/cctv5.m3u8#http://d.example.com/cctv5.m3u8

卫视频道,#genre#
东方卫视,http://e.example.com/dftv.m3u8`;

describe("live txt 纯函数", () => {
  it("解析分组/频道/多地址，同名频道合并", () => {
    const { groups, warnings } = parseLiveTxt(SAMPLE_TXT);
    expect(warnings).toHaveLength(0);
    expect(groups).toHaveLength(2);
    expect(groups[0]!.name).toBe("央视频道");
    expect(groups[0]!.channels).toHaveLength(2); // CCTV-1 合并两行
    expect(groups[0]!.channels[0]!.urls).toHaveLength(2);
    expect(groups[0]!.channels[1]!.urls).toHaveLength(2);
  });

  it("序列化与解析往返一致", () => {
    const { groups } = parseLiveTxt(SAMPLE_TXT);
    const txt = serializeLiveTxt(groups);
    const reparsed = parseLiveTxt(txt);
    expect(reparsed.groups).toEqual(groups);
  });

  it("无效行进 warnings，分组前的频道跳过", () => {
    const { groups, warnings } = parseLiveTxt(
      "孤儿频道,http://x.m3u8\n分组,#genre#\n坏行\n频道,not-a-url\n频道,http://ok.m3u8",
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.channels).toHaveLength(1);
    expect(warnings.length).toBeGreaterThanOrEqual(3);
  });
});

describe("直播源端点", () => {
  let req: (path: string, init?: RequestInit) => Promise<Response>;
  let appDb: ReturnType<typeof createDb>;

  beforeAll(async () => {
    ({ req, appDb } = await makeApp());
  });

  async function createGroupAndChannel(name = "央视频道") {
    const g = (await (
      await req("/api/lives", { method: "POST", body: JSON.stringify({ name }) })
    ).json()) as { id: number };
    const ch = (await (
      await req(`/api/lives/${g.id}/channels`, {
        method: "POST",
        body: JSON.stringify({ name: "CCTV-1", urls: ["http://a.example.com/cctv1.m3u8"] }),
      })
    ).json()) as { id: number };
    return { groupId: g.id, channelId: ch.id };
  }

  it("分组与频道 CRUD 全流程", async () => {
    const { groupId, channelId } = await createGroupAndChannel();

    // 列表含嵌套频道
    const list = (await (await req("/api/lives")).json()) as { items: LiveGroup[] };
    expect(list.items).toHaveLength(1);
    expect(list.items[0]!.channels).toHaveLength(1);
    expect(list.items[0]!.channels[0]!.urls).toEqual(["http://a.example.com/cctv1.m3u8"]);

    // 改名频道、追加地址
    const upd = await req(`/api/lives/channels/${channelId}`, {
      method: "PUT",
      body: JSON.stringify({
        name: "CCTV-1 综合",
        urls: ["http://a.example.com/cctv1.m3u8", "http://b.example.com/cctv1.m3u8"],
      }),
    });
    expect(upd.status).toBe(200);
    const ch = (await upd.json()) as { name: string; urls: string[] };
    expect(ch.name).toBe("CCTV-1 综合");
    expect(ch.urls).toHaveLength(2);

    // 分组改名
    const gupd = await req(`/api/lives/${groupId}`, {
      method: "PUT",
      body: JSON.stringify({ name: "央视频道" }),
    });
    expect(gupd.status).toBe(200);
  });

  it("txt 导入：同名分组归并、同频道地址合并、去重", async () => {
    // 复用上一用例已建的"央视频道"分组（CCTV-1 综合已有 a、b 两路地址）
    const res = await req("/api/lives/import-txt", {
      method: "POST",
      body: JSON.stringify({
        text: SAMPLE_TXT.replace("CCTV-1,http://a.example.com/cctv1.m3u8\n", ""),
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      groupsCreated: number;
      channelsCreated: number;
      urlsMerged: number;
    };
    // 央视频道同名归并；卫视频道新建
    expect(body.groupsCreated).toBe(1);
    // 新建频道 = CCTV-1（导入名与改名后的「CCTV-1 综合」不同名 → 独立新建）、
    // CCTV-5、东方卫视；同名同址的归并逻辑已由纯函数用例覆盖
    expect(body.channelsCreated).toBe(3);

    const list = (await (await req("/api/lives")).json()) as { items: LiveGroup[] };
    const cctv = list.items
      .find((g) => g.name === "央视频道")!
      .channels.find((ch) => ch.name === "CCTV-1 综合")!;
    expect(cctv.urls).toHaveLength(2); // 原频道地址不受影响、无重复
  });

  it("成员关系生效：成员频道出现在 live.txt，非成员不出现", async () => {
    const { channelId } = await createGroupAndChannel("成员输出组");
    const { channelId: outsideId } = await createGroupAndChannel("非成员组");

    // 成员关系：只含成员输出组的频道
    await setDefaultMembers(appDb.db, {
      siteIds: [],
      channelIds: [channelId],
      parseIds: [],
    });

    // live.txt 公开可访问，含成员频道、不含非成员
    const txt1 = await req("/api/config/live.txt");
    expect(txt1.status).toBe(200);
    const text1 = await txt1.text();
    expect(text1).toContain("CCTV-1");
    expect(text1).not.toContain("非成员组");

    // 移出成员 → 不输出
    await setDefaultMembers(appDb.db, { siteIds: [], channelIds: [], parseIds: [] });
    const text2 = await (await req("/api/config/live.txt")).text();
    expect(text2).not.toContain("成员输出组");
    void outsideId;
  });

  it("repo.json 的 lives 指向 live.txt（有成员频道时）", async () => {
    const { channelId } = await createGroupAndChannel("lives输出组");
    await setDefaultMembers(appDb.db, {
      siteIds: [],
      channelIds: [channelId],
      parseIds: [],
    });

    const res = await req("/api/config/repo.json");
    const cfg = (await res.json()) as { lives: Array<{ type: number; url: string }> };
    expect(cfg.lives).toHaveLength(1);
    expect(cfg.lives[0]!.type).toBe(0);
    expect(cfg.lives[0]!.url).toContain("/api/config/live.txt");
  });

  it("txt 导出含全部分组（与方案成员无关，备份用途）", async () => {
    const res = await req("/api/lives/export-txt");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("非成员组");
    expect(text).toContain("#genre#");
  });

  it("删除分组级联删除频道", async () => {
    const { groupId } = await createGroupAndChannel("级联删除组");
    const del = await req(`/api/lives/${groupId}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    const list = (await (await req("/api/lives")).json()) as { items: LiveGroup[] };
    expect(list.items.find((g) => g.name === "级联删除组")).toBeUndefined();
  });
});
