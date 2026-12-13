import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { performCheck } from "../src/health/check.js";
import type { Site } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

interface CheckResult {
  siteId: number;
  name: string;
  ok: boolean;
  latencyMs: number;
  reason?: string;
}

/** 构造带登录态、已迁移内存库与注入 fetch stub 的 app */
async function makeApp(fetchFn: typeof fetch) {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig, fetchFn });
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
  return { req, addSite };
}

/** 上游返回标准 maccms JSON */
const okFetch: typeof fetch = async () =>
  new Response(JSON.stringify({ code: 1, msg: "数据列表", list: [] }), { status: 200 });

describe("performCheck 探测逻辑", () => {
  it("type 1：maccms 结构 → ok；自动补 ac=list", async () => {
    let requested = "";
    const spy: typeof fetch = async (input) => {
      requested = String(input);
      return okFetch(input);
    };
    const r = await performCheck(1, "https://a.com/api.php/provide/vod", spy);
    expect(r.ok).toBe(true);
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
    expect(requested).toContain("ac=list");
  });

  it("type 1：已有 ac 参数的 URL 不重复追加", async () => {
    let requested = "";
    const spy: typeof fetch = async (input) => {
      requested = String(input);
      return okFetch(input);
    };
    await performCheck(1, "https://a.com/api.php/provide/vod?ac=list", spy);
    expect(requested).toBe("https://a.com/api.php/provide/vod?ac=list");
  });

  it("type 1：非 maccms 结构判失效", async () => {
    const bad: typeof fetch = async () =>
      new Response(JSON.stringify({ hello: "world" }), { status: 200 });
    const r = await performCheck(1, "https://a.com/api.php/provide/vod", bad);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("JSON 结构不符合 maccms");
  });

  it("HTTP 非 2xx 判失效并记录状态码", async () => {
    const r = await performCheck(
      1,
      "https://a.com/api.php/provide/vod",
      async () => new Response("err", { status: 403 }),
    );
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("HTTP 403");
  });

  it("网络错误/超时判失效并记录原因", async () => {
    const r = await performCheck(
      1,
      "https://a.com/api.php/provide/vod",
      async () => {
        throw new DOMException("The operation was aborted.", "AbortError");
      },
    );
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("超时");
  });

  it("type 0：XML 格式 → ok；JSON 响应判失效", async () => {
    const xml: typeof fetch = async () =>
      new Response('<?xml version="1.0"?><rss><video></video></rss>', { status: 200 });
    expect((await performCheck(0, "https://a.com/api.php/provide/vod/at/xml", xml)).ok).toBe(true);
    expect(
      (await performCheck(0, "https://a.com/api.php/provide/vod/at/xml", okFetch)).ok,
    ).toBe(false);
  });

  it("type 3：非 URL 接口直接跳过", async () => {
    const r = await performCheck(3, "csp_XXX", okFetch);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("无法直接探测");
  });

  it("type 3 js 爬虫：抓脚本解析 host → 探测资源站", async () => {
    const code = `var host='https://res.example.com'; var rule={title:'t',host:host,url:'/api.php'};`;
    const stub: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : (input as Request).url;
      if (u.includes("script.example.com")) return new Response(code, { status: 200 });
      if (u.includes("res.example.com"))
        return new Response('{"code":1,"list":[{"id":1}]}', { status: 200 });
      return new Response("", { status: 404 });
    };
    const r = await performCheck(3, "https://script.example.com/spider.js", stub, {
      spiderType: "js",
    });
    expect(r.ok).toBe(true);
    expect(r.host).toBe("res.example.com");
  });

  it("type 3 python 爬虫：抓 py 脚本解析 host → 探测资源站", async () => {
    const code = `# http://comment.example.com\nhost = 'https://pyres.example.com'`;
    const stub: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : (input as Request).url;
      if (u.includes("pyscript.example.com")) return new Response(code, { status: 200 });
      if (u.includes("pyres.example.com")) return new Response("ok", { status: 200 });
      return new Response("", { status: 404 });
    };
    const r = await performCheck(3, "https://pyscript.example.com/spider.py", stub, {
      spiderType: "python",
    });
    expect(r.ok).toBe(true);
    expect(r.host).toBe("pyres.example.com");
  });

  it("type 3 js 爬虫：已落库 host 时直接探测，不再抓脚本", async () => {
    const stub: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : (input as Request).url;
      expect(u).not.toContain("script.example.com");
      return new Response("ok", { status: 200 });
    };
    const r = await performCheck(3, "https://script.example.com/spider.js", stub, {
      spiderType: "js",
      host: "res.example.com",
    });
    expect(r.ok).toBe(true);
    expect(r.host).toBe("res.example.com");
  });

  it("type 4：2xx JSON → ok", async () => {
    const r = await performCheck(4, "https://a.com/api/ping", okFetch);
    expect(r.ok).toBe(true);
  });
});

describe("测活端点", () => {
  let req: (path: string, init?: RequestInit) => Promise<Response>;
  let addSite: (body: Record<string, unknown>) => Promise<Site>;

  beforeAll(async () => {
    ({ req, addSite } = await makeApp(okFetch));
  });

  it("单站测活：ok 写记录并更新健康状态", async () => {
    const site = await addSite({
      name: "好站",
      type: 1,
      url: "https://good.example.com/api.php/provide/vod",
    });
    const res = await req(`/api/sites/${site.id}/check`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as CheckResult;
    expect(body.ok).toBe(true);
    expect(body.latencyMs).toBeGreaterThanOrEqual(0);

    // 站点列表健康状态变为 ok，且带最近测活信息
    const list = (await (await req("/api/sites?health=ok")).json()) as { items: Site[] };
    const listed = list.items.find((s) => s.id === site.id);
    expect(listed).toBeTruthy();
    expect(listed!.lastCheck).not.toBeNull();
    expect(listed!.lastCheck!.ok).toBe(true);
    expect(listed!.lastCheck!.latencyMs).toBeGreaterThanOrEqual(0);
    expect(new Date(listed!.lastCheck!.checkedAt).toISOString()).toBeTruthy();

    // 记录可查询
    const records = (await (await req(`/api/sites/${site.id}/health-records`)).json()) as {
      items: Array<{ ok: boolean; latencyMs: number; checkedAt: string }>;
    };
    expect(records.items).toHaveLength(1);
    expect(records.items[0]!.ok).toBe(true);
    expect(new Date(records.items[0]!.checkedAt).toISOString()).toBeTruthy();
  });

  it("失效站点测活后标记 failed，且不删除数据", async () => {
    const { req: req2, addSite: add2 } = await makeApp(
      async () => new Response("err", { status: 500 }),
    );
    const site = await add2({ name: "坏站", type: 1, url: "https://bad.example.com/api.php/provide/vod" });
    const res = await req2(`/api/sites/${site.id}/check`, { method: "POST" });
    const body = (await res.json()) as CheckResult;
    expect(body.ok).toBe(false);
    expect(body.reason).toBe("HTTP 500");

    const list = (await (await req2("/api/sites?health=failed")).json()) as { items: Site[] };
    expect(list.items.some((s) => s.id === site.id)).toBe(true);
    // 数据仍在
    const all = (await (await req2("/api/sites")).json()) as { items: Site[] };
    expect(all.items.some((s) => s.id === site.id)).toBe(true);
  });

  it("全部测活：并行检查所有站点（含停用）并逐个返回结果", async () => {
    const { req: req3, addSite: add3 } = await makeApp(async (input) => {
      const url = String(input);
      return url.includes("good")
        ? okFetch(input)
        : new Response("err", { status: 503 });
    });
    await add3({ name: "好站", type: 1, url: "https://good.example.com/api.php/provide/vod" });
    await add3({ name: "坏站", type: 1, url: "https://bad.example.com/api.php/provide/vod" });
    await add3({
      name: "停用站",
      type: 1,
      url: "https://good.example.com/api.php/provide/vod",
      enabled: false,
    });

    const res = await req3("/api/sites/check-all", { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { checked: number; results: CheckResult[] };
    expect(body.checked).toBe(3);
    const byName = Object.fromEntries(body.results.map((r) => [r.name, r]));
    expect(byName["好站"]!.ok).toBe(true);
    expect(byName["坏站"]!.ok).toBe(false);
    expect(byName["停用站"]!.ok).toBe(true);
  });

  it("不存在的站点测活返回 404", async () => {
    const res = await req("/api/sites/99999/check", { method: "POST" });
    expect(res.status).toBe(404);
  });

  it("测活记录每站点滚动保留 10 条", async () => {
    // 轮流返回可/败，保证 12 条记录内容可区分
    let flip = false;
    const { req: req4, addSite: add4 } = await makeApp(async (input) => {
      return flip ? okFetch(input) : new Response("err", { status: 500 });
    });
    const site = await add4({ name: "高频站", type: 1, url: "https://flip.example.com/api.php/provide/vod" });
    for (let i = 0; i < 12; i++) {
      flip = i % 2 === 0;
      const res = await req4(`/api/sites/${site.id}/check`, { method: "POST" });
      expect(res.status).toBe(200);
    }
    const records = (await (await req4(`/api/sites/${site.id}/health-records`)).json()) as {
      items: Array<{ ok: boolean; checkedAt: string }>;
    };
    expect(records.items).toHaveLength(10);
    // 最新的在前（第 12 次 i=11 为奇数 → 失败），最早的 2 条被挤出
    expect(records.items[0]!.ok).toBe(false);
    expect(records.items[9]!.ok).toBe(true);
  });

  it("JS 爬虫源精测端点：分步结果 + host 落库", async () => {
    const code = `var host='https://res.example.com'; var rule={title:'t',host:host,url:'/api.php',searchUrl:'/api.php?wd=**',searchable:1,home:function(pg){return request(host+'/api.php?pg='+pg)}};`;
    const stub: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : (input as Request).url;
      if (u.includes("spider-test.example.com")) return new Response(code, { status: 200 });
      return okFetch(input);
    };
    const { req: req5, addSite: add5 } = await makeApp(stub);
    const site = await add5({
      name: "js爬虫",
      type: 3,
      url: "https://spider-test.example.com/spider.js",
      spiderType: "js",
    });
    const res = await req5(`/api/sites/${site.id}/spider-test`, {
      method: "POST",
      body: JSON.stringify({ action: "full" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      steps: Array<{ action: string; ok: boolean; host: string | null }>;
    };
    expect(body.steps.map((s) => s.action)).toEqual(["init", "home", "search"]);
    expect(body.ok).toBe(true);

    const list = (await (await req5("/api/sites")).json()) as { items: Site[] };
    expect(list.items.find((s) => s.id === site.id)!.host).toBe("res.example.com");
  });
});
