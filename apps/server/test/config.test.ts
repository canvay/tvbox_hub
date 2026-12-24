import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { setDefaultMembers } from "../src/profiles/membership.js";
import type { Site, TvboxRepoConfig } from "@tvbox-hub/shared";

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
  const addSite = async (body: Record<string, unknown>) => {
    const res = await req("/api/sites", { method: "POST", body: JSON.stringify(body) });
    expect(res.status).toBe(201);
    return (await res.json()) as Site;
  };
  return { req, addSite, appDb };
}

describe("GET /api/config/repo.json", () => {
  it("无需鉴权即可访问（TVBox 客户端场景）", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const app = createApp({ db: appDb, auth: authConfig });
    const res = await app.request("/api/config/repo.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  it("无成员时输出合法的空单仓配置", async () => {
    const { req } = await makeApp();
    const res = await req("/api/config/repo.json");
    expect(res.status).toBe(200);
    const cfg = (await res.json()) as TvboxRepoConfig;
    expect(cfg.spider).toBe("");
    expect(cfg.sites).toEqual([]);
    expect(cfg.lives).toEqual([]);
    expect(cfg.parses).toEqual([]);
    expect(cfg.rules).toEqual([]);
    // 默认方案预置事实标准 flags
    expect(cfg.flags).toEqual(["youku", "qq", "iqiyi", "m3u8"]);
  });

  it("只包含默认方案成员站点，字段映射与 key 稳定唯一", async () => {
    const { req, addSite, appDb } = await makeApp();
    const a = await addSite({
      name: "量子资源网",
      type: 1,
      url: "https://cj.lziapi.com/api.php/provide/vod/",
    });
    await addSite({
      name: "不入方案的站",
      type: 1,
      url: "https://excluded.example.com/api.php/provide/vod",
    });
    const b = await addSite({
      name: "暴风资源",
      type: 1,
      url: "https://bfzy.tv/api.php/provide/vod",
    });

    // 成员关系：甲、乙入默认方案，中间的站不入
    await setDefaultMembers(appDb.db, { siteIds: [a.id, b.id], channelIds: [], parseIds: [] });

    const res = await req("/api/config/repo.json");
    const cfg = (await res.json()) as TvboxRepoConfig;
    expect(cfg.sites).toHaveLength(2);

    const [first, second] = cfg.sites;
    expect(first!.key).toBe(`hub_${a.id}`);
    expect(first!.name).toBe("量子资源网");
    expect(first!.type).toBe(1);
    expect(first!.api).toBe("https://cj.lziapi.com/api.php/provide/vod/");
    expect(first!.searchable).toBe(1);
    expect(first!.quickSearch).toBe(1);
    expect(first!.filterable).toBe(1);
    expect(second!.key).toBe(`hub_${b.id}`);
    expect(second!.name).toBe("暴风资源");
  });

  it("站点按方案成员顺序输出（自定义顺序覆盖 id 升序）", async () => {
    const { req, addSite, appDb } = await makeApp();
    const a = await addSite({ name: "甲站", type: 1, url: "https://a.com/api.php/provide/vod" });
    const b = await addSite({ name: "乙站", type: 1, url: "https://b.com/api.php/provide/vod" });
    // 刻意逆序写入：输出应跟随成员顺序，而不是站点 id 升序
    await setDefaultMembers(appDb.db, { siteIds: [b.id, a.id], channelIds: [], parseIds: [] });

    const res = await req("/api/config/repo.json");
    const cfg = (await res.json()) as TvboxRepoConfig;
    expect(cfg.sites.map((s) => s.key)).toEqual([`hub_${b.id}`, `hub_${a.id}`]);
  });

  it("flags 可经成员关系外单独配置（预置事实标准，未勾选时兜底）", async () => {
    // 预置 flags 来自迁移种子；无自定义覆盖时兜底为 DEFAULT_FLAGS
    const { req, addSite, appDb } = await makeApp();
    const a = await addSite({ name: "甲站", type: 1, url: "https://a.com/api.php/provide/vod" });
    await setDefaultMembers(appDb.db, { siteIds: [a.id], channelIds: [], parseIds: [] });

    const cfg = (await (await req("/api/config/repo.json")).json()) as TvboxRepoConfig;
    expect(cfg.flags).toEqual(["youku", "qq", "iqiyi", "m3u8"]);
  });

  it("#188 配置输出无后端上架门禁：下架成员直接请求仍照常输出", async () => {
    const { req, addSite } = await makeApp();
    const site = await addSite({
      name: "未上架接口",
      type: 1,
      url: "https://unlisted.example.com/api.php/provide/vod",
    });
    expect(site.listingStatus).toBe("unlisted");
    const groupRes = await req("/api/lives", {
      method: "POST",
      body: JSON.stringify({ name: "未上架频道组" }),
    });
    expect(groupRes.status).toBe(201);
    const group = (await groupRes.json()) as { id: number; listingStatus: string };
    expect(group.listingStatus).toBe("unlisted");
    const channelRes = await req(`/api/lives/${group.id}/channels`, {
      method: "POST",
      body: JSON.stringify({
        name: "未上架频道",
        urls: [{ url: "https://unlisted.example.com/live.m3u8" }],
      }),
    });
    expect(channelRes.status).toBe(201);
    const channel = (await channelRes.json()) as { id: number; listingStatus: string };
    expect(channel.listingStatus).toBe("unlisted");

    const membersRes = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [site.id],
        parseIds: [],
        liveMembers: [{ kind: "group", id: group.id }],
      }),
    });
    expect(membersRes.status).toBe(200);

    const cfg = (await (await req("/api/config/repo.json")).json()) as TvboxRepoConfig;
    expect(cfg.sites.map((s) => s.key)).toEqual([`hub_${site.id}`]);
    expect(cfg.lives.map((l) => l.group)).toEqual(["未上架频道组"]);
    const txt = await (await req("/api/config/live.txt")).text();
    expect(txt).toContain("未上架频道");
    expect(channel.id).toBeGreaterThan(0);
  });
});
