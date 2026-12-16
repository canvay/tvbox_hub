import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { parseTvboxConfig, type Site, type TvboxRepoConfig } from "@tvbox-hub/shared";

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
  return { req, rawApp: (p: string, i?: RequestInit) => app.request(p, i), addSite, appDb };
}

const baseSite = { name: "属性站", type: 1, url: "https://example.com/api.php/provide/vod" };

describe("站点属性 CRUD", () => {
  it("新增时写入全部站点级属性并在 DTO 回显", async () => {
    const { addSite } = await makeApp();
    const site = await addSite({
      ...baseSite,
      ext: '{"flag":"ad"}',
      jar: "https://example.com/spider.jar;md5;abc",
      searchable: 0,
      quickSearch: 0,
      filterable: 0,
      hide: 1,
      categories: ["电影", "电视剧"],
      style: "poster",
    });
    expect(site.ext).toBe('{"flag":"ad"}');
    expect(site.jar).toBe("https://example.com/spider.jar;md5;abc");
    expect(site.searchable).toBe(0);
    expect(site.quickSearch).toBe(0);
    expect(site.filterable).toBe(0);
    expect(site.hide).toBe(1);
    expect(site.categories).toEqual(["电影", "电视剧"]);
    expect(site.style).toBe("poster");
  });

  it("未提供可选属性时使用默认值，输出行为与旧版一致", async () => {
    const { req, addSite, rawApp } = await makeApp();
    const site = await addSite(baseSite);
    expect(site.searchable).toBe(1);
    expect(site.quickSearch).toBe(1);
    expect(site.filterable).toBe(1);
    expect(site.hide).toBe(0);
    expect(site.categories).toEqual([]);
    expect(site.ext).toBeNull();
    expect(site.jar).toBeNull();
    expect(site.style).toBeNull();

    await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: [site.id], channelIds: [], parseIds: [] }),
    });
    const cfg = (await rawApp("/api/config/repo.json").then((r) => r.json())) as TvboxRepoConfig;
    expect(cfg.sites[0]).toMatchObject({ searchable: 1, quickSearch: 1, filterable: 1 });
    expect(cfg.sites[0]).not.toHaveProperty("hide");
    expect(cfg.sites[0]).not.toHaveProperty("ext");
  });

  it("更新可清空扩展参数并改开关；非法 0/1 被拒绝", async () => {
    const { req, addSite } = await makeApp();
    const site = await addSite({ ...baseSite, ext: "x", searchable: 1 });
    const updated = await req(`/api/sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ ext: null, hide: 1, searchable: 0 }),
    });
    expect(updated.status).toBe(200);
    const dto = (await updated.json()) as Site;
    expect(dto.ext).toBeNull();
    expect(dto.hide).toBe(1);
    expect(dto.searchable).toBe(0);

    const bad = await req(`/api/sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ searchable: 2 }),
    });
    expect(bad.status).toBe(400);
  });
});

describe("配置输出中的站点属性", () => {
  it("输出站点级属性；方案级播放覆盖单独生效，未覆盖站点不输出", async () => {
    const { req, addSite, rawApp } = await makeApp();
    const a = await addSite({
      ...baseSite,
      ext: "e1",
      jar: "j1.jar",
      categories: ["电影"],
      style: "list",
      searchable: 0,
      hide: 1,
    });
    const b = await addSite({ ...baseSite, name: "继承站", url: "https://example.com/b" });
    await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [a.id, b.id],
        channelIds: [],
        parseIds: [],
        siteOverrides: [
          { siteId: a.id, playerType: 1, playerUrl: "https://example.com/parse", clickSelector: "x;#id" },
        ],
      }),
    });

    const cfg = (await rawApp("/api/config/repo.json").then((r) => r.json())) as TvboxRepoConfig;
    expect(cfg.sites[0]).toMatchObject({
      key: `hub_${a.id}`,
      ext: "e1",
      jar: "j1.jar",
      categories: ["电影"],
      style: "list",
      searchable: 0,
      hide: 1,
      playerType: 1,
      playerUrl: "https://example.com/parse",
      clickSelector: "x;#id",
    });
    expect(cfg.sites[1]).not.toHaveProperty("playerType");
    expect(cfg.sites[1]).not.toHaveProperty("hide");
  });

  it("成员端点回读覆盖；非法 siteId 被拒绝", async () => {
    const { req, addSite } = await makeApp();
    const a = await addSite(baseSite);
    const res = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [a.id],
        channelIds: [],
        parseIds: [],
        siteOverrides: [{ siteId: a.id, playerType: 10 }],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { siteOverrides: Array<{ siteId: number; playerType: number }> };
    expect(body.siteOverrides).toEqual([{ siteId: a.id, playerType: 10, playerUrl: null, clickSelector: null }]);

    const bad = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [a.id],
        channelIds: [],
        parseIds: [],
        siteOverrides: [{ siteId: 999 }],
      }),
    });
    expect(bad.status).toBe(400);
  });
});

describe("配置导入保留站点属性", () => {
  it("parseTvboxConfig 提取 ext / 站点 jar（含后缀）/ 开关 / 分类 / 风格", () => {
    const parsed = parseTvboxConfig(
      JSON.stringify({
        spider: "https://cdn.example.com/global.jar",
        sites: [
          {
            name: "java站",
            type: 3,
            api: "csp_Demo",
            jar: "./jars/a.jar;md5;123",
            ext: "ext-value",
            categories: ["电影"],
            style: "poster",
            searchable: 0,
            hide: 1,
          },
        ],
        lives: [],
        parses: [],
      }),
      { baseUrl: "https://example.com/conf.json" },
    );
    expect(parsed.sites[0]).toMatchObject({
      ext: "ext-value",
      jar: "https://example.com/jars/a.jar;md5;123",
      jarUrl: "https://example.com/jars/a.jar",
      categories: ["电影"],
      style: "poster",
      searchable: 0,
      hide: 1,
    });
  });

  it("执行导入时把属性落库", async () => {
    const { req, appDb } = await makeApp();
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [
          {
            name: "导入站",
            type: 1,
            api: "https://example.com/import-api",
            ext: "imported-ext",
            jar: "https://example.com/import.jar;md5;x",
            categories: ["综艺"],
            style: "list",
            searchable: 0,
            hide: 1,
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const sites = appDb.sqlite.prepare("SELECT * FROM sites WHERE url = ?").all("https://example.com/import-api") as Array<Record<string, unknown>>;
    expect(sites).toHaveLength(1);
    expect(sites[0]!.ext).toBe("imported-ext");
    expect(sites[0]!.jar).toBe("https://example.com/import.jar;md5;x");
    expect(sites[0]!.categories).toBe('["综艺"]');
    expect(sites[0]!.style).toBe("list");
    expect(sites[0]!.searchable).toBe(0);
    expect(sites[0]!.hide).toBe(1);
  });
});
