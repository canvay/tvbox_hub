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
  return { req, addSite, appDb };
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
    expect(r.targetHosts?.map((t) => t.host)).toEqual(["a.com"]);
    expect(r.targetHosts?.[0]!.ok).toBe(true);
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
    const r = await performCheck(1, "https://a.com/api.php/provide/vod", async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("超时");
  });

  it("type 0：XML 格式 → ok；JSON 响应判失效", async () => {
    const xml: typeof fetch = async () =>
      new Response('<?xml version="1.0"?><rss><video></video></rss>', { status: 200 });
    const ok = await performCheck(0, "https://a.com/api.php/provide/vod/at/xml", xml);
    expect(ok.ok).toBe(true);
    expect(ok.targetHosts?.map((t) => t.host)).toEqual(["a.com"]);
    expect((await performCheck(0, "https://a.com/api.php/provide/vod/at/xml", okFetch)).ok).toBe(
      false,
    );
  });

  it("type 3：非 URL 接口直接跳过", async () => {
    const r = await performCheck(3, "csp_XXX", okFetch);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("无法直接探测");
    expect(r.targetHosts).toEqual([]);
  });

  it("type 3 js 爬虫：抓脚本解析 host → 探测资源站（可达即正常，不要求 2xx/内容）", async () => {
    const code = `var host='https://res.example.com'; var rule={title:'t',host:host,url:'/api.php'};`;
    const stub: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : (input as Request).url;
      if (u.includes("script.example.com")) return new Response(code, { status: 200 });
      // 资源站返回 500 且空响应体，仍只按 host 可达判为正常
      if (u.includes("res.example.com")) return new Response("", { status: 500 });
      return new Response("", { status: 404 });
    };
    const r = await performCheck(3, "https://script.example.com/spider.js", stub, {
      spiderType: "js",
    });
    expect(r.ok).toBe(true);
    expect(r.reason).toBeUndefined();
    expect(r.host).toBe("res.example.com");
    expect(r.targetHosts?.map((t) => t.host)).toEqual(["res.example.com"]);
    expect(r.targetHosts?.[0]!.ok).toBe(true);
  });

  it("type 3 脚本解析出多个疑似目标站时全部回传并逐项探测", async () => {
    const code = [
      "var host='https://declared.example.com';",
      "var api1='https://frequent.example.com/a';",
      "var api2='https://frequent.example.com/b';",
      "var api3='https://other.example.com/c';",
      "// https://comment.example.com/not-a-target",
    ].join("\n");
    const stub: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : (input as Request).url;
      if (u.includes("multi-script.example.com")) return new Response(code, { status: 200 });
      if (u.includes("declared.example.com")) return new Response("", { status: 500 });
      return new Response("", { status: 200 });
    };
    const r = await performCheck(3, "https://multi-script.example.com/spider.js", stub, {
      spiderType: "js",
    });
    expect(r.ok).toBe(true);
    expect(r.targetHosts?.map((t) => t.host)).toEqual([
      "declared.example.com",
      "frequent.example.com",
      "other.example.com",
    ]);
    // 声明 host 可达性单独记录：这里 500 仍视为可达（fetch 未抛错）
    expect(r.targetHosts?.[0]!.ok).toBe(true);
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

  it("type 3 js 爬虫：已落库 host 作为首选候选优先探测", async () => {
    const code = "var host='https://other.example.com';";
    const stub: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : (input as Request).url;
      if (u.includes("script-pref.example.com")) return new Response(code, { status: 200 });
      return new Response("ok", { status: 200 });
    };
    const r = await performCheck(3, "https://script-pref.example.com/spider.js", stub, {
      spiderType: "js",
      host: "res.example.com",
    });
    expect(r.ok).toBe(true);
    expect(r.host).toBe("res.example.com");
    expect(r.targetHosts?.map((t) => t.host)).toEqual(["res.example.com", "other.example.com"]);
  });

  it("type 3：资源站 host 可达但响应为空/非 JSON/非 2xx 仍判检测正常", async () => {
    const responses = [
      new Response("", { status: 200 }),
      new Response("not json", { status: 200 }),
      new Response("", { status: 404 }),
    ];
    for (const res of responses) {
      const r = await performCheck(3, "https://script.example.com/spider.js", async () => res, {
        spiderType: "js",
        host: "res.example.com",
      });
      expect(r.ok).toBe(true);
      expect(r.reason).toBeUndefined();
      expect(r.host).toBe("res.example.com");
    }
  });

  it("type 3：资源站超时/网络错误仍判检测失败并给出原因", async () => {
    const timeout: typeof fetch = async () => {
      throw new DOMException("The operation was aborted.", "TimeoutError");
    };
    const r1 = await performCheck(3, "https://script.example.com/spider.js", timeout, {
      spiderType: "js",
      host: "res.example.com",
    });
    expect(r1.ok).toBe(false);
    expect(r1.reason).toContain("超时");
    expect(r1.host).toBe("res.example.com");

    const networkError: typeof fetch = async () => {
      throw new Error("network down");
    };
    const r2 = await performCheck(3, "https://script.example.com/spider.js", networkError, {
      spiderType: "js",
      host: "res.example.com",
    });
    expect(r2.ok).toBe(false);
    expect(r2.reason).toContain("network down");
    expect(r2.host).toBe("res.example.com");
  });

  it("type 4：2xx JSON → ok", async () => {
    const r = await performCheck(4, "https://a.com/api/ping", okFetch);
    expect(r.ok).toBe(true);
    expect(r.targetHosts?.map((t) => t.host)).toEqual(["a.com"]);
  });
});

describe("检测端点", () => {
  let req: (path: string, init?: RequestInit) => Promise<Response>;

  beforeAll(async () => {
    ({ req } = await makeApp(okFetch));
  });

  async function addResourceSite(
    request: (path: string, init?: RequestInit) => Promise<Response>,
    host: string,
    name: string,
  ): Promise<{ id: number }> {
    const res = await request("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host, name }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: number };
  }

  it("单站检测：只探 host，ok 写记录并更新健康状态", async () => {
    const site = await addResourceSite(req, "good.example.com", "好站");
    const res = await req(`/api/resource-sites/${site.id}/check`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as CheckResult;
    expect(body.ok).toBe(true);
    expect(body.latencyMs).toBeGreaterThanOrEqual(0);

    const list = (await (await req("/api/resource-sites?health=ok")).json()) as {
      items: Array<{
        id: number;
        lastCheck: { ok: boolean; latencyMs: number; checkedAt: string } | null;
      }>;
    };
    const listed = list.items.find((s) => s.id === site.id);
    expect(listed).toBeTruthy();
    expect(listed!.lastCheck!.ok).toBe(true);
    expect(listed!.lastCheck!.latencyMs).toBeGreaterThanOrEqual(0);
    expect(new Date(listed!.lastCheck!.checkedAt).toISOString()).toBeTruthy();

    const records = (await (await req(`/api/resource-sites/${site.id}/health-records`)).json()) as {
      items: Array<{ ok: boolean; latencyMs: number; checkedAt: string }>;
    };
    expect(records.items).toHaveLength(1);
    expect(records.items[0]!.ok).toBe(true);
  });

  it("失效站点检测后标记 failed，且不删除数据", async () => {
    const { req: req2 } = await makeApp(async () => {
      throw new Error("网络不可达");
    });
    const site = await addResourceSite(req2, "bad.example.com", "坏站");
    const res = await req2(`/api/resource-sites/${site.id}/check`, { method: "POST" });
    const body = (await res.json()) as CheckResult;
    expect(body.ok).toBe(false);
    expect(body.reason).toContain("网络不可达");

    const list = (await (await req2("/api/resource-sites?health=failed")).json()) as {
      items: Array<{ id: number }>;
    };
    expect(list.items.some((s) => s.id === site.id)).toBe(true);
    const all = (await (await req2("/api/resource-sites")).json()) as {
      items: Array<{ id: number }>;
    };
    expect(all.items.some((s) => s.id === site.id)).toBe(true);
  });

  it("不存在的站点检测返回 404", async () => {
    const res = await req("/api/resource-sites/99999/check", { method: "POST" });
    expect(res.status).toBe(404);
  });

  it("检测记录每站点滚动保留 10 条", async () => {
    let flip = false;
    const { req: req4 } = await makeApp(async (input) => {
      if (flip) return okFetch(input);
      throw new Error("失效");
    });
    const site = await addResourceSite(req4, "flip.example.com", "高频站");
    for (let i = 0; i < 12; i++) {
      flip = i % 2 === 0;
      const res = await req4(`/api/resource-sites/${site.id}/check`, { method: "POST" });
      expect(res.status).toBe(200);
    }
    const records = (await (
      await req4(`/api/resource-sites/${site.id}/health-records`)
    ).json()) as {
      items: Array<{ ok: boolean }>;
    };
    expect(records.items).toHaveLength(10);
    expect(records.items[0]!.ok).toBe(false);
    expect(records.items[9]!.ok).toBe(true);
  });

  it("检测记录同毫秒时按 id 倒序稳定返回", async () => {
    const { req: req5, appDb } = await makeApp(okFetch);
    const site = await addResourceSite(req5, "tie.example.com", "同毫秒站");
    const now = Date.now();
    const insert = appDb.sqlite.prepare(
      "INSERT INTO health_checks (site_id, ok, latency_ms, reason, checked_at) VALUES (?, ?, 0, NULL, ?)",
    );
    for (let i = 0; i < 12; i++) {
      insert.run(site.id, i % 2 === 0 ? 1 : 0, now);
    }
    const records = (await (
      await req5(`/api/resource-sites/${site.id}/health-records`)
    ).json()) as { items: Array<{ ok: boolean }> };
    expect(records.items.map((r) => r.ok)).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
  });
});
