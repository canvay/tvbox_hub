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

/** 配置导入必须指明来源外部数据源（#184）：每个 app 预置一个，id 在 makeApp 里记下 */
let IMPORT_SOURCE: { type: "external-config"; id: number };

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
  const addJar = async (name: string, url: string) => {
    const res = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name, url }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: number };
  };
  const config = await req("/api/external-configs", {
    method: "POST",
    // text 复用为快照，不请求网络
    body: JSON.stringify({
      name: "测试外部数据源",
      url: "https://hub.example.com/c.json",
      text: "{}",
    }),
  });
  IMPORT_SOURCE = { type: "external-config", id: ((await config.json()) as { id: number }).id };

  return { req, rawApp: (p: string, i?: RequestInit) => app.request(p, i), addSite, addJar, appDb };
}

const baseSite = { name: "属性站", type: 1, url: "https://example.com/api.php/provide/vod" };

describe("站点属性 CRUD", () => {
  it("新增时写入扩展参数与 Jar 包绑定（jarId）并在 DTO 回显", async () => {
    const { addSite, addJar } = await makeApp();
    const jar = await addJar("属性包", "https://example.com/spider.jar;md5;abc");
    const site = await addSite({
      ...baseSite,
      ext: '{"flag":"ad"}',
      jarId: jar.id,
    });
    expect(site.ext).toBe('{"flag":"ad"}');
    expect(site.jarId).toBe(jar.id);
    // 展示类字段不属于站点属性
    expect(site).not.toHaveProperty("searchable");
    expect(site).not.toHaveProperty("hide");
    expect(site).not.toHaveProperty("categories");
    expect(site).not.toHaveProperty("style");
  });

  it("未提供可选属性时输出仍保持默认展示行为", async () => {
    const { req, addSite, rawApp } = await makeApp();
    const site = await addSite(baseSite);
    expect(site.ext).toBeNull();
    expect(site.jarId).toBeNull();

    await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: [site.id], channelIds: [], parseIds: [] }),
    });
    const cfg = (await rawApp("/api/config/repo.json").then((r) => r.json())) as TvboxRepoConfig;
    expect(cfg.sites[0]).toMatchObject({ searchable: 1, quickSearch: 1, filterable: 1 });
    expect(cfg.sites[0]).not.toHaveProperty("hide");
    expect(cfg.sites[0]).not.toHaveProperty("categories");
    expect(cfg.sites[0]).not.toHaveProperty("style");
  });

  it("更新可清空扩展参数；非法站点属性被拒绝", async () => {
    const { req, addSite, addJar } = await makeApp();
    const jar = await addJar("更新包", "https://example.com/j.jar");
    const site = await addSite({ ...baseSite, ext: "x" });
    const updated = await req(`/api/sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ ext: null, jarId: jar.id }),
    });
    expect(updated.status).toBe(200);
    const dto = (await updated.json()) as Site;
    expect(dto.ext).toBeNull();
    expect(dto.jarId).toBe(jar.id);

    const bad = await req(`/api/sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ ext: "a".repeat(2001) }),
    });
    expect(bad.status).toBe(400);
  });
});

describe("配置输出中的方案级覆盖", () => {
  it("输出站点级属性；九项方案覆盖逐站生效，未覆盖站点用默认值", async () => {
    const { req, addSite, addJar, rawApp } = await makeApp();
    const jar = await addJar("输出包", "https://example.com/j1.jar;md5;abc");
    const a = await addSite({ ...baseSite, ext: "e1", jarId: jar.id });
    const b = await addSite({ ...baseSite, name: "继承站", url: "https://example.com/b" });
    await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [a.id, b.id],
        channelIds: [],
        parseIds: [],
        siteOverrides: [
          {
            siteId: a.id,
            categories: ["电影", "电视剧"],
            style: "list",
            searchable: 0,
            quickSearch: 0,
            filterable: 0,
            hide: 1,
            playerType: 1,
            playerUrl: "https://example.com/parse",
            clickSelector: "x;#id",
          },
        ],
      }),
    });

    const cfg = (await rawApp("/api/config/repo.json").then((r) => r.json())) as TvboxRepoConfig;
    expect(cfg.sites[0]).toMatchObject({
      key: `hub_${a.id}`,
      ext: "e1",
      jar: "https://example.com/j1.jar;md5;abc",
      categories: ["电影", "电视剧"],
      style: "list",
      searchable: 0,
      quickSearch: 0,
      filterable: 0,
      hide: 1,
      playerType: 1,
      playerUrl: "https://example.com/parse",
      clickSelector: "x;#id",
    });
    expect(cfg.sites[1]).toMatchObject({ searchable: 1, quickSearch: 1, filterable: 1 });
    expect(cfg.sites[1]).not.toHaveProperty("hide");
    expect(cfg.sites[1]).not.toHaveProperty("categories");
    expect(cfg.sites[1]).not.toHaveProperty("playerType");
  });

  it("成员端点回读九项覆盖；非法 siteId / 非法值被拒绝", async () => {
    const { req, addSite } = await makeApp();
    const a = await addSite(baseSite);
    const res = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [a.id],
        channelIds: [],
        parseIds: [],
        siteOverrides: [
          { siteId: a.id, categories: ["电影"], style: "poster", hide: 1, playerType: 10 },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { siteOverrides: Array<Record<string, unknown>> };
    expect(body.siteOverrides).toEqual([
      {
        siteId: a.id,
        searchable: null,
        quickSearch: null,
        filterable: null,
        hide: 1,
        categories: ["电影"],
        style: "poster",
        playerType: 10,
        playerUrl: null,
        clickSelector: null,
      },
    ]);

    const badId = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [a.id],
        channelIds: [],
        parseIds: [],
        siteOverrides: [{ siteId: 999 }],
      }),
    });
    expect(badId.status).toBe(400);

    const badValue = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [a.id],
        channelIds: [],
        parseIds: [],
        siteOverrides: [{ siteId: a.id, categories: "电影" }],
      }),
    });
    expect(badValue.status).toBe(400);
  });
});

describe("配置导入保留站点属性", () => {
  it("parseTvboxConfig 只提取 ext / 站点 jar（含后缀）；分类/风格/开关不随站点导入", () => {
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
    });
    expect(parsed.sites[0]).not.toHaveProperty("categories");
    expect(parsed.sites[0]).not.toHaveProperty("searchable");
  });

  it("执行导入时把扩展参数落库，Java 接口绑定 Jar 包", async () => {
    const { req, appDb } = await makeApp();
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source: IMPORT_SOURCE,
        sites: [
          {
            name: "导入站",
            type: 1,
            api: "https://example.com/import-api",
            ext: "imported-ext",
            categories: ["综艺"],
            style: "list",
          },
          {
            name: "导入 Java 接口",
            type: 3,
            api: "csp_IMPORT_ATTR",
            ext: "java-ext",
            jarBinding: {
              url: "https://example.com/import.jar",
              md5: "x",
              suffix: ";md5;x",
              source: "site",
            },
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const sites = appDb.sqlite
      .prepare("SELECT * FROM sites WHERE url = ?")
      .all("https://example.com/import-api") as Array<Record<string, unknown>>;
    expect(sites).toHaveLength(1);
    expect(sites[0]!.ext).toBe("imported-ext");
    expect(sites[0]!).not.toHaveProperty("jar");
    expect(sites[0]!).not.toHaveProperty("categories");
    expect(sites[0]!).not.toHaveProperty("style");

    const javaRows = appDb.sqlite
      .prepare("SELECT * FROM sites WHERE url = ?")
      .all("csp_IMPORT_ATTR") as Array<Record<string, unknown>>;
    expect(javaRows).toHaveLength(1);
    expect(javaRows[0]!.ext).toBe("java-ext");
    expect(javaRows[0]!.jar_id).toBeTruthy();
  });
});
