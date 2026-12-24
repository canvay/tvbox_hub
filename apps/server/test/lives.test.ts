import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { setDefaultMembers } from "../src/profiles/membership.js";
import {
  classifyLiveEntry,
  joinGroupName,
  normalizeLiveLines,
  parseLiveBuiltin,
  parseLiveFile,
  parseLiveLine,
  parseLiveM3u,
  parseLiveTxt,
  serializeLiveLine,
  serializeLiveM3u,
  serializeLiveTxt,
  splitGroupName,
} from "@tvbox-hub/shared";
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

  it("M3U 序列化与解析往返一致", () => {
    const { groups } = parseLiveTxt(SAMPLE_TXT);
    const m3u = serializeLiveM3u(groups);
    expect(m3u.startsWith("#EXTM3U\n")).toBe(true);
    const reparsed = parseLiveM3u(m3u);
    expect(reparsed.warnings).toHaveLength(0);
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

  async function createGroupAndChannel(name = "央视频道", channelName = "CCTV-1") {
    const g = (await (
      await req("/api/lives", { method: "POST", body: JSON.stringify({ name }) })
    ).json()) as { id: number };
    const ch = (await (
      await req(`/api/lives/${g.id}/channels`, {
        method: "POST",
        body: JSON.stringify({ name: channelName, urls: ["http://a.example.com/cctv1.m3u8"] }),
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
    expect(list.items[0]!.channels[0]!.urls).toEqual([{ url: "http://a.example.com/cctv1.m3u8" }]);

    // 改名频道、追加地址
    const upd = await req(`/api/lives/channels/${channelId}`, {
      method: "PUT",
      body: JSON.stringify({
        name: "CCTV-1 综合",
        urls: ["http://a.example.com/cctv1.m3u8", "http://b.example.com/cctv1.m3u8"],
      }),
    });
    expect(upd.status).toBe(200);
    const ch = (await upd.json()) as { name: string; urls: Array<{ url: string; name?: string }> };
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
      duplicateSkipped: Array<{ field: string; value: string; existingName: string }>;
    };
    // 央视频道同名归并；卫视频道新建
    expect(body.groupsCreated).toBe(1);
    // CCTV-1 的线路地址已在「CCTV-1 综合」下存在 → 按线路地址跳过、不另建频道；
    // 新建频道 = CCTV-5、东方卫视
    expect(body.channelsCreated).toBe(2);
    expect(body.duplicateSkipped).toEqual([
      expect.objectContaining({
        field: "线路地址",
        value: "http://b.example.com/cctv1.m3u8",
        existingName: "CCTV-1 综合",
      }),
    ]);

    const list = (await (await req("/api/lives")).json()) as { items: LiveGroup[] };
    const cctv = list.items
      .find((g) => g.name === "央视频道")!
      .channels.find((ch) => ch.name === "CCTV-1 综合")!;
    expect(cctv.urls).toHaveLength(2); // 原频道地址不受影响、无重复
  });

  it("成员关系生效：订阅成员的频道出现在 live.txt，非成员不出现", async () => {
    const { groupId } = await createGroupAndChannel("成员输出组", "成员频道");
    await createGroupAndChannel("非成员组", "非成员频道");

    const created = await req("/api/live-subscriptions", {
      method: "POST",
      body: JSON.stringify({ name: "成员订阅", slug: "member-live" }),
    });
    const sub = (await created.json()) as { id: number };
    await req(`/api/live-subscriptions/${sub.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [groupId] }),
    });
    await setDefaultMembers(appDb.db, {
      siteIds: [],
      channelIds: [],
      parseIds: [],
      // 内置形式的订阅成员才把频道并入 live.txt
      liveMembers: [{ kind: "subscription", id: sub.id, form: "builtin" }],
    });

    const txt1 = await req("/api/config/live.txt");
    expect(txt1.status).toBe(200);
    const text1 = await txt1.text();
    expect(text1).toContain("成员频道");
    expect(text1).not.toContain("非成员组");

    await setDefaultMembers(appDb.db, {
      siteIds: [],
      channelIds: [],
      parseIds: [],
      subscriptionIds: [],
    });
    const text2 = await (await req("/api/config/live.txt")).text();
    expect(text2).not.toContain("成员输出组");
  });

  it("repo.json 的 lives 指向订阅地址（外链形式）", async () => {
    const { groupId } = await createGroupAndChannel("lives输出组");
    const created = await req("/api/live-subscriptions", {
      method: "POST",
      body: JSON.stringify({ name: "lives 订阅", slug: "lives-sub" }),
    });
    const sub = (await created.json()) as { id: number };
    await req(`/api/live-subscriptions/${sub.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [groupId] }),
    });
    await setDefaultMembers(appDb.db, {
      siteIds: [],
      parseIds: [],
      liveMembers: [{ kind: "subscription", id: sub.id, form: "external" }],
    });

    const res = await req("/api/config/repo.json");
    const cfg = (await res.json()) as { lives: Array<{ type: number; url: string }> };
    expect(cfg.lives).toHaveLength(1);
    expect(cfg.lives[0]!.type).toBe(0);
    expect(cfg.lives[0]!.url).toContain("/api/live/s/lives-sub.txt");
  });

  it("txt 导出含全部分组（与方案成员无关，备份用途）", async () => {
    const res = await req("/api/lives/export-txt");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("非成员组");
    expect(text).toContain("#genre#");
  });

  it("导出端点支持 txt/m3u 与按 ids 限定范围", async () => {
    const { groupId } = await createGroupAndChannel("导出格式组", "导出格式频道");
    const txt = await (await req("/api/lives/export?format=txt")).text();
    expect(txt).toContain("导出格式组");
    const m3u = await (await req("/api/lives/export?format=m3u")).text();
    expect(m3u.startsWith("#EXTM3U")).toBe(true);
    expect(m3u).toContain('group-title="导出格式组"');
    expect(await (await req(`/api/lives/export?format=m3u&ids=${groupId}`)).text()).toContain(
      "导出格式组",
    );
    expect(await (await req("/api/lives/export?format=m3u&ids=999999")).text()).not.toContain(
      "导出格式组",
    );
  });

  it("批量删除分组与频道", async () => {
    const a = await createGroupAndChannel("批量组甲");
    const b = await createGroupAndChannel("批量组乙");
    const invalid = await req("/api/lives/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [0] }),
    });
    expect(invalid.status).toBe(400);

    const deleteGroups = await req("/api/lives/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [a.groupId, b.groupId, 999999] }),
    });
    expect(deleteGroups.status).toBe(200);
    expect(await deleteGroups.json()).toEqual({ deleted: 2, missing: 1 });

    async function createStandaloneChannel(name: string): Promise<number> {
      const res = await req("/api/lives/channels", {
        method: "POST",
        body: JSON.stringify({ name, urls: ["http://standalone.example.com/a.m3u8"] }),
      });
      expect(res.status).toBe(201);
      return ((await res.json()) as { id: number }).id;
    }
    const c1 = await createStandaloneChannel("批量频道甲");
    const c2 = await createStandaloneChannel("批量频道乙");
    const deleteChannels = await req("/api/lives/channels/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [c1, c2, 999999] }),
    });
    expect(deleteChannels.status).toBe(200);
    expect(await deleteChannels.json()).toEqual({ deleted: 2, missing: 1 });
  });

  it("删除分组级联删除频道", async () => {
    const { groupId } = await createGroupAndChannel("级联删除组");
    const del = await req(`/api/lives/${groupId}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    const list = (await (await req("/api/lives")).json()) as { items: LiveGroup[] };
    expect(list.items.find((g) => g.name === "级联删除组")).toBeUndefined();
  });
});

describe("线路名与组密码", () => {
  it("TXT 解析线路名并从组名拆出密码，导出时拼回", () => {
    const text =
      "密码频道_1234,#genre#\n加密台,http://a.example.com/x.m3u8$高清#http://b.example.com/x.m3u8$标清";
    const { groups, warnings } = parseLiveTxt(text);
    expect(warnings).toHaveLength(0);
    expect(groups[0]!.name).toBe("密码频道");
    expect(groups[0]!.password).toBe("1234");
    expect(groups[0]!.channels[0]!.urls).toEqual([
      { url: "http://a.example.com/x.m3u8", name: "高清" },
      { url: "http://b.example.com/x.m3u8", name: "标清" },
    ]);
    expect(serializeLiveTxt(groups).trim()).toBe(text.trim());
  });

  it("旧地址与混排线路统一为对象，含 $ 的 URL 不误拆", () => {
    expect(normalizeLiveLines(["http://a.m3u8", { url: "http://b.m3u8", name: "HD" }])).toEqual([
      { url: "http://a.m3u8" },
      { url: "http://b.m3u8", name: "HD" },
    ]);
    expect(parseLiveLine("http://x.com/a$b.m3u8")).toEqual({ url: "http://x.com/a$b.m3u8" });
    expect(joinGroupName("组", "pw")).toBe("组_pw");
    expect(splitGroupName("组_pw")).toEqual({ name: "组", password: "pw" });
    expect(serializeLiveLine({ url: "http://a", name: "HD" })).toBe("http://a$HD");
  });

  it("组密码与线路名经 API 保存并在 TXT 往返", async () => {
    const { req } = await makeApp();
    const g = await req("/api/lives", {
      method: "POST",
      body: JSON.stringify({ name: "VIP", password: "8888" }),
    });
    expect(g.status).toBe(201);
    const group = (await g.json()) as { id: number; password?: string };
    expect(group.password).toBe("8888");
    const c = await req(`/api/lives/${group.id}/channels`, {
      method: "POST",
      body: JSON.stringify({
        name: "频道",
        urls: [{ url: "http://a.example.com/c.m3u8", name: "高清" }],
      }),
    });
    expect(c.status).toBe(201);
    const txt = await (await req("/api/lives/export-txt")).text();
    expect(txt).toContain("VIP_8888,#genre#");
    expect(txt).toContain("频道,http://a.example.com/c.m3u8$高清");
  });
});

describe("M3U 与直播条目格式判定", () => {
  it("解析 M3U 的 group-title、显示名与 tvg-name 候补", () => {
    const m3u = `#EXTM3U
#EXTINF:-1 tvg-id="cctv1" tvg-name="CCTV-1" group-title="央视频道",CCTV-1 综合
http://a.example.com/cctv1.m3u8
#EXTINF:-1 tvg-name="湖南卫视" group-title="卫视频道_1234",
http://b.example.com/hnws.m3u8`;
    const { groups, warnings } = parseLiveM3u(m3u);
    expect(warnings).toHaveLength(0);
    expect(groups).toHaveLength(2);
    expect(groups[0]!.name).toBe("央视频道");
    expect(groups[0]!.channels[0]!.name).toBe("CCTV-1 综合");
    expect(groups[1]!.password).toBe("1234");
    expect(groups[1]!.channels[0]!.name).toBe("湖南卫视");
  });

  it("parseLiveFile 自动识别 TXT 与 M3U", () => {
    expect(parseLiveFile("组,#genre#\n频道,http://a.m3u8").groups[0]!.name).toBe("组");
    expect(
      parseLiveFile('#EXTM3U\n#EXTINF:-1 group-title="组",频道\nhttp://a.m3u8').groups[0]!.name,
    ).toBe("组");
  });

  it("按 channels / url / 皆无 判定条目格式", () => {
    expect(classifyLiveEntry({ group: "x", channels: [] })).toBe("builtin");
    expect(classifyLiveEntry({ name: "x", url: "http://x" })).toBe("external");
    expect(classifyLiveEntry({ name: "x" })).toBe("invalid");
    expect(classifyLiveEntry(null)).toBe("invalid");
  });

  it("解析内置 lives 条目为组、频道与线路", () => {
    const { groups, warnings } = parseLiveBuiltin([
      {
        group: "央视频道",
        channels: [{ name: "CCTV-1", urls: ["http://a.m3u8$高清", "http://b.m3u8$标清"] }],
      },
      { group: "密码频道_1234", channels: [{ name: "某台", urls: ["http://c.m3u8"] }] },
    ]);
    expect(warnings).toHaveLength(0);
    expect(groups).toHaveLength(2);
    expect(groups[0]!.channels[0]!.urls[0]!.name).toBe("高清");
    expect(groups[1]!.password).toBe("1234");
  });
});
