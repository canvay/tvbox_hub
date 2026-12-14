import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { setDefaultMembers } from "../src/profiles/membership.js";
import type { Site } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

/** 建一个带登录态与已迁移内存库的 app；返回请求辅助函数 */
async function makeApp(fetchFn?: typeof fetch) {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig, ...(fetchFn ? { fetchFn } : {}) });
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

let req: (path: string, init?: RequestInit) => Promise<Response>;
let appDb: ReturnType<typeof createDb>;

beforeAll(async () => {
  ({ req, appDb } = await makeApp());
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
    expect(site.tags).toEqual([]);
    expect(site.healthStatus).toBe("unknown");
    expect(site.remark).toBeNull();
    expect(new Date(site.createdAt).toISOString()).toBeTruthy();
  });

  it("创建带备注与多个文本标签的站点", async () => {
    const res = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        ...validSite,
        name: "备用站",
        remark: "备用源",
        tags: ["常用源", "爬虫源"],
      }),
    });
    expect(res.status).toBe(201);
    const site = (await res.json()) as Site;
    expect(site.remark).toBe("备用源");
    expect(site.tags).toEqual(["常用源", "爬虫源"]);
  });

  it("type 3 爬虫源可用多标签进一步分类；标签自动去空白与去重", async () => {
    const res = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "爬虫甲",
        type: 3,
        url: "https://spider.example.com/csp_XXX",
        tags: [" 爬虫 ", "影视", "爬虫", ""],
      }),
    });
    expect(res.status).toBe(201);
    const site = (await res.json()) as Site;
    expect(site.tags).toEqual(["爬虫", "影视"]);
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
      body: JSON.stringify({ tags: "not-an-array" }),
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
    const { req: r, appDb: db } = await makeApp();
    const fixtures = [
      { name: "苹果CMS主站", type: 1, url: "https://a.com/api.php/provide/vod" },
      { name: "老站XML", type: 0, url: "https://b.com/api.php/provide/vod/at/xml" },
      { name: "爬虫源", type: 3, url: "https://c.com/spider.js" },
      { name: "苹果CMS备用", type: 1, url: "https://d.com/api.php/provide/vod" },
    ];
    for (const f of fixtures) {
      const res = await r("/api/sites", { method: "POST", body: JSON.stringify(f) });
      expect(res.status).toBe(201);
    }
    return { r, db };
  }

  it("全量列表默认按创建时间倒序", async () => {
    const { r } = await seed();
    const res = await r("/api/sites");
    const { items } = (await res.json()) as { items: Site[] };
    expect(items).toHaveLength(4);
    for (let i = 1; i < items.length; i++) {
      expect(items[i]!.createdAt <= items[i - 1]!.createdAt).toBe(true);
    }
  });

  it("按名称搜索、类型筛选、标签筛选、健康筛选", async () => {
    const { r, appDb } = await seed();
    // 老站XML 打两个标签，验证 tag 筛选精确匹配
    const list1 = (await (await r("/api/sites?search=老站XML")).json()) as { items: Site[] };
    await r(`/api/sites/${list1.items[0]!.id}`, {
      method: "PUT",
      body: JSON.stringify({ tags: ["XML", "备用"] }),
    });

    const search = (await (await r("/api/sites?search=苹果CMS")).json()) as { items: Site[] };
    expect(search.items).toHaveLength(2);

    const byType = (await (await r("/api/sites?type=1")).json()) as { items: Site[] };
    expect(byType.items.every((s) => s.type === 1)).toBe(true);
    expect(byType.items).toHaveLength(2);

    const byTag = (await (await r("/api/sites?tag=XML")).json()) as { items: Site[] };
    expect(byTag.items).toHaveLength(1);
    expect(byTag.items[0]!.name).toBe("老站XML");
    const noTag = (await (await r("/api/sites?tag=不存在")).json()) as { items: Site[] };
    expect(noTag.items).toHaveLength(0);

    const unknown = (await (await r("/api/sites?health=unknown")).json()) as { items: Site[] };
    expect(unknown.items).toHaveLength(4);
    const ok = (await (await r("/api/sites?health=ok")).json()) as { items: Site[] };
    expect(ok.items).toHaveLength(0);
    void appDb;
  });

  it("组合筛选与按名称排序", async () => {
    const { r } = await seed();
    const res = await r("/api/sites?search=站&sort=name&order=asc");
    const { items } = (await res.json()) as { items: Site[] };
    // 含"站"字的只有「老站XML」「苹果CMS主站」
    expect(items).toHaveLength(2);
    // SQLite ORDER BY 是码点排序（老 U+8001 < 苹 U+82F9），非拼音序
    const names = items.map((s) => s.name);
    expect(names).toEqual(["老站XML", "苹果CMS主站"]);
  });

  it("筛选参数非法返回 400", async () => {
    const { r } = await seed();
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

  it("未登录访问方案成员端点返回 401", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const app = createApp({ db: appDb, auth: authConfig });
    const res = await app.request("/api/profiles/default/members");
    expect(res.status).toBe(401);
  });

  it("成员端点：读取默认方案成员（迁移种子语义）", async () => {
    const { req, appDb } = await makeApp();
    const members = (await (await req("/api/profiles/default/members")).json()) as {
      siteIds: number[];
      channelIds: number[];
      parseIds: number[];
      flagValues: string[];
    };
    expect(members.flagValues).toEqual(["youku", "qq", "iqiyi", "m3u8"]);
    void appDb;
  });

  it("成员端点：set-replace 语义与非法参数", async () => {
    const { req, addSite, appDb } = await makeApp();
    const s = await addSite({ name: "成员站", type: 1, url: "https://m.example.com/api.php/provide/vod" });
    const a = await addSite({ name: "非成员站", type: 1, url: "https://n.example.com/api.php/provide/vod" });

    const put = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: [s.id], channelIds: [], parseIds: [] }),
    });
    expect(put.status).toBe(200);
    const members = (await put.json()) as { siteIds: number[] };
    expect(members.siteIds).toEqual([s.id]);

    const bad = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: ["x"], channelIds: [], parseIds: [] }),
    });
    expect(bad.status).toBe(400);
    void appDb;
  });

  it("站点删除后自动从成员关系中消失（级联）", async () => {
    const { req, addSite, appDb } = await makeApp();
    const s = await addSite({ name: "将删站", type: 1, url: "https://del.example.com/api.php/provide/vod" });
    await setDefaultMembers(appDb.db, { siteIds: [s.id], channelIds: [], parseIds: [] });
    await req(`/api/sites/${s.id}`, { method: "DELETE" });
    const members = (await (await req("/api/profiles/default/members")).json()) as {
      siteIds: number[];
    };
    expect(members.siteIds).toEqual([]);
  });
});

describe("爬虫类型分类（type=3）", () => {
  it("按 api 形态自动识别 js / python / java / http / unknown", async () => {
    const { req } = await makeApp();
    const cases: Array<{ api: string; expected: string }> = [
      { api: "./demo.js", expected: "js" },
      { api: "./demo.py", expected: "python" },
      { api: "csp_Demo", expected: "java" },
      { api: "https://x.example.com/spider/index", expected: "http" },
      { api: "csp_Weird?x=1", expected: "java" }, // query 不应干扰判定
      { api: "other", expected: "unknown" },
    ];
    for (const [index, c] of cases.entries()) {
      const res = await req("/api/sites", {
        method: "POST",
        body: JSON.stringify({ name: `爬虫${index}`, type: 3, url: c.api }),
      });
      expect(res.status, c.api).toBe(201);
      const site = (await res.json()) as Site;
      expect(site.spiderType, c.api).toBe(c.expected);
    }
  });

  it("非 type=3 站点 spiderType 为 null；非 URL 仅 type=3 允许", async () => {
    const { req } = await makeApp();
    const ok = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify(validSite),
    });
    expect(((await ok.json()) as Site).spiderType).toBeNull();

    const bad = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ ...validSite, url: "csp_Demo" }), // type=1 不允许非 URL
    });
    expect(bad.status).toBe(400);
  });

  it("手动覆盖保持有效，URL 变化后按新地址重新推断", async () => {
    const { req } = await makeApp();
    const created = (await (
      await req("/api/sites", {
        method: "POST",
        body: JSON.stringify({ name: "覆盖测试", type: 3, url: "csp_Demo" }),
      })
    ).json()) as Site;
    expect(created.spiderType).toBe("java");

    // 手选覆盖为 python
    const override = await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ spiderType: "python" }),
    });
    expect(((await override.json()) as Site).spiderType).toBe("python");

    // 只改备注：覆盖保持
    const remarkOnly = await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ remark: "仍保留手选" }),
    });
    expect(((await remarkOnly.json()) as Site).spiderType).toBe("python");

    // URL 变化：按新地址重推
    const changed = await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ url: "./new.js" }),
    });
    expect(((await changed.json()) as Site).spiderType).toBe("js");
  });

  it("按 spiderType 筛选与非法值校验", async () => {
    const { req } = await makeApp();
    await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ name: "JS源", type: 3, url: "./a.js" }),
    });
    await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ name: "Java源", type: 3, url: "csp_A" }),
    });
    const js = (await (await req("/api/sites?spiderType=js")).json()) as { items: Site[] };
    expect(js.items).toHaveLength(1);
    expect(js.items[0]!.name).toBe("JS源");
    expect((await req("/api/sites?spiderType=bogus")).status).toBe(400);
    expect(
      (
        await req("/api/sites", {
          method: "POST",
          body: JSON.stringify({ name: "非法", type: 3, url: "./a.js", spiderType: "bogus" }),
        })
      ).status,
    ).toBe(400);
  });
});

describe("站点批量操作", () => {
  it("批量测活：只探测指定 id 并写回健康状态，不存在的 id 计入 missing", async () => {
    const okFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ code: 1, list: [] }), { status: 200 });
    const { req: reqBatch, addSite: addBatch } = await makeApp(okFetch);
    const a = await addBatch({ name: "批量甲", type: 1, url: "https://a.example.com/api.php" });
    const b = await addBatch({ name: "批量乙", type: 1, url: "https://b.example.com/api.php" });

    const res = await reqBatch("/api/sites/batch/check", {
      method: "POST",
      body: JSON.stringify({ ids: [a.id, 99999] }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      checked: number;
      missing: number;
      results: Array<{ siteId: number; ok: boolean }>;
    };
    expect(body.checked).toBe(1);
    expect(body.missing).toBe(1);
    expect(body.results.map((r) => r.siteId)).toEqual([a.id]);
    expect(body.results[0]!.ok).toBe(true);

    const list = (await (await reqBatch("/api/sites")).json()) as { items: Site[] };
    expect(list.items.find((s) => s.id === a.id)!.healthStatus).toBe("ok");
    expect(list.items.find((s) => s.id === b.id)!.healthStatus).toBe("unknown");
  });

  it("批量删除：只删除指定站点，非法 ids 返回 400", async () => {
    const { req: reqDel, addSite: addDel } = await makeApp();
    const a = await addDel({ name: "删甲", type: 1, url: "https://a.example.com/api.php" });
    const b = await addDel({ name: "删乙", type: 1, url: "https://b.example.com/api.php" });

    const res = await reqDel("/api/sites/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [a.id, 99999] }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { deleted: number; missing: number };
    expect(body).toEqual({ deleted: 1, missing: 1 });

    const list = (await (await reqDel("/api/sites")).json()) as { items: Site[] };
    expect(list.items.map((s) => s.id)).not.toContain(a.id);
    expect(list.items.map((s) => s.id)).toContain(b.id);
    expect(
      (await reqDel("/api/sites/batch/delete", {
        method: "POST",
        body: JSON.stringify({ ids: "bad" }),
      })).status,
    ).toBe(400);
  });
});

describe("站点标签多选筛选", () => {
  it("标签选项带引用数，列表按多个标签命中任一", async () => {
    const { req: reqTag, addSite: addTag } = await makeApp();
    await addTag({
      name: "标签甲站",
      type: 1,
      url: "https://taga.example.com/api.php",
      tags: ["常用", "影视"],
    });
    await addTag({
      name: "标签乙站",
      type: 1,
      url: "https://tagb.example.com/api.php",
      tags: ["影视"],
    });

    const options = (await (await reqTag("/api/sites/tags")).json()) as {
      items: Array<{ name: string; count: number }>;
    };
    expect(options.items).toEqual([
      { name: "影视", count: 2 },
      { name: "常用", count: 1 },
    ]);

    const filtered = (await (await reqTag("/api/sites?tag=常用&tag=影视")).json()) as {
      items: Site[];
    };
    expect(filtered.items.map((s) => s.name).sort()).toEqual(["标签乙站", "标签甲站"]);
    const single = (await (await reqTag("/api/sites?tag=常用")).json()) as { items: Site[] };
    expect(single.items.map((s) => s.name)).toEqual(["标签甲站"]);
  });
});
