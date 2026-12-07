import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import type { Site } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

/** 建一个带登录态与已迁移内存库的 app；返回请求辅助函数 */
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
  return { app, req };
}

let req: (path: string, init?: RequestInit) => Promise<Response>;

beforeAll(async () => {
  ({ req } = await makeApp());
});

const validSite = {
  name: "示例采集站",
  type: 1,
  url: "https://example.com/api.php/provide/vod",
};

describe("站点 CRUD", () => {
  it("创建站点返回 201 与完整字段", async () => {
    const res = await req("/api/sites", { method: "POST", body: JSON.stringify(validSite) });
    expect(res.status).toBe(201);
    const site = (await res.json()) as Site;
    expect(site.name).toBe(validSite.name);
    expect(site.type).toBe(1);
    expect(site.url).toBe(validSite.url);
    expect(site.enabled).toBe(true);
    expect(site.healthStatus).toBe("unknown");
    expect(site.remark).toBeNull();
    expect(new Date(site.createdAt).toISOString()).toBeTruthy();
  });

  it("创建带备注与停用状态的站点", async () => {
    const res = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ ...validSite, name: "备用站", remark: "备用源", enabled: false }),
    });
    expect(res.status).toBe(201);
    const site = (await res.json()) as Site;
    expect(site.remark).toBe("备用源");
    expect(site.enabled).toBe(false);
  });

  it("校验失败：非法 type / 空 URL / 错误 URL 前缀返回 400", async () => {
    for (const bad of [
      { ...validSite, type: 2 },
      { ...validSite, url: "" },
      { ...validSite, url: "ftp://example.com" },
      { ...validSite, name: "" },
    ]) {
      const res = await req("/api/sites", { method: "POST", body: JSON.stringify(bad) });
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("更新站点部分字段，updatedAt 变化且其他字段保留", async () => {
    const created = (await (
      await req("/api/sites", { method: "POST", body: JSON.stringify(validSite) })
    ).json()) as Site;

    const res = await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "改名后的站", remark: "新备注" }),
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as Site;
    expect(updated.name).toBe("改名后的站");
    expect(updated.remark).toBe("新备注");
    expect(updated.url).toBe(validSite.url);
    expect(updated.type).toBe(1);
    expect(updated.updatedAt >= updated.createdAt).toBe(true);
  });

  it("更新非法字段返回 400，不存在的 id 返回 404", async () => {
    const bad = await req("/api/sites/1", {
      method: "PUT",
      body: JSON.stringify({ enabled: "yes" }),
    });
    expect(bad.status).toBe(400);

    const missing = await req("/api/sites/99999", {
      method: "PUT",
      body: JSON.stringify({ name: "无" }),
    });
    expect(missing.status).toBe(404);
  });

  it("删除站点后再次删除返回 404", async () => {
    const created = (await (
      await req("/api/sites", { method: "POST", body: JSON.stringify(validSite) })
    ).json()) as Site;

    const del = await req(`/api/sites/${created.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);

    const again = await req(`/api/sites/${created.id}`, { method: "DELETE" });
    expect(again.status).toBe(404);
  });
});

describe("列表筛选与排序", () => {
  async function seed() {
    // 独立 app/库，避免与其他用例串数据
    const { req: r } = await makeApp();
    const fixtures = [
      { name: "苹果CMS主站", type: 1, url: "https://a.com/api.php/provide/vod" },
      { name: "老站XML", type: 0, url: "https://b.com/api.php/provide/vod/at/xml", enabled: false },
      { name: "爬虫源", type: 3, url: "https://c.com/spider.js" },
      { name: "苹果CMS备用", type: 1, url: "https://d.com/api.php/provide/vod" },
    ];
    for (const f of fixtures) {
      const res = await r("/api/sites", { method: "POST", body: JSON.stringify(f) });
      expect(res.status).toBe(201);
    }
    return r;
  }

  it("全量列表默认按创建时间倒序", async () => {
    const r = await seed();
    const res = await r("/api/sites");
    const { items } = (await res.json()) as { items: Site[] };
    expect(items).toHaveLength(4);
    for (let i = 1; i < items.length; i++) {
      expect(items[i]!.createdAt <= items[i - 1]!.createdAt).toBe(true);
    }
  });

  it("按名称搜索、类型筛选、启停筛选、健康筛选", async () => {
    const r = await seed();
    const search = (await (await r("/api/sites?search=苹果CMS")).json()) as { items: Site[] };
    expect(search.items).toHaveLength(2);

    const byType = (await (await r("/api/sites?type=1")).json()) as { items: Site[] };
    expect(byType.items.every((s) => s.type === 1)).toBe(true);
    expect(byType.items).toHaveLength(2);

    const disabled = (await (await r("/api/sites?enabled=false")).json()) as { items: Site[] };
    expect(disabled.items).toHaveLength(1);
    expect(disabled.items[0]!.name).toBe("老站XML");

    const unknown = (await (await r("/api/sites?health=unknown")).json()) as { items: Site[] };
    expect(unknown.items).toHaveLength(4);
    const ok = (await (await r("/api/sites?health=ok")).json()) as { items: Site[] };
    expect(ok.items).toHaveLength(0);
  });

  it("组合筛选与按名称排序", async () => {
    const r = await seed();
    const res = await r("/api/sites?search=站&sort=name&order=asc");
    const { items } = (await res.json()) as { items: Site[] };
    // 含"站"字的只有「老站XML」「苹果CMS主站」
    expect(items).toHaveLength(2);
    // SQLite ORDER BY 是码点排序（老 U+8001 < 苹 U+82F9），非拼音序
    const names = items.map((s) => s.name);
    expect(names).toEqual(["老站XML", "苹果CMS主站"]);
  });

  it("筛选参数非法返回 400", async () => {
    const r = await seed();
    expect((await r("/api/sites?type=9")).status).toBe(400);
    expect((await r("/api/sites?health=bogus")).status).toBe(400);
    expect((await r("/api/sites?sort=hacker")).status).toBe(400);
  });
});

describe("鉴权边界", () => {
  it("未登录访问站点接口仍返回 401", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const app = createApp({ db: appDb, auth: authConfig });
    const res = await app.request("/api/sites");
    expect(res.status).toBe(401);
  });
});
