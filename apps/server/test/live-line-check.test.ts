import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

async function makeApp(fetchFn?: typeof fetch) {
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
  return { req };
}

type StubReply = { status?: number; throwName?: string; message?: string };
function stubFetch(reply: (url: string) => StubReply): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const r = reply(url);
    if (r.throwName) {
      const err = new Error(r.message ?? "boom") as Error & { name: string };
      err.name = r.throwName;
      throw err;
    }
    return new Response("", { status: r.status ?? 200 });
  }) as typeof fetch;
}

describe("播放线路连通性探测端点", () => {
  it("逐条并行探测，结果按入参顺序返回并保留线路名", async () => {
    const { req } = await makeApp(
      stubFetch((url) => ({ status: url.includes("b.example") ? 503 : 200 })),
    );
    const res = await req("/api/lives/check-lines", {
      method: "POST",
      body: JSON.stringify({
        urls: [
          { url: "http://a.example.com/1.m3u8", name: "高清" },
          "http://b.example.com/2.m3u8$标清",
          { url: "http://c.example.com/3.m3u8" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: Array<{
        url: string;
        name?: string;
        ok: boolean;
        latencyMs: number;
        reason: string | null;
      }>;
    };
    expect(body.results.map((r) => r.url)).toEqual([
      "http://a.example.com/1.m3u8",
      "http://b.example.com/2.m3u8",
      "http://c.example.com/3.m3u8",
    ]);
    expect(body.results[0]).toMatchObject({ ok: true, reason: null, name: "高清" });
    expect(body.results[1]).toMatchObject({ ok: false, reason: "HTTP 503", name: "标清" });
    expect(body.results[2]).toMatchObject({ ok: true, reason: null });
    expect(body.results.every((r) => typeof r.latencyMs === "number")).toBe(true);
  });

  it("3xx 视为连通", async () => {
    const { req } = await makeApp(stubFetch(() => ({ status: 302 })));
    const res = await req("/api/lives/check-lines", {
      method: "POST",
      body: JSON.stringify({ urls: [{ url: "http://a.example.com/1.m3u8" }] }),
    });
    const body = (await res.json()) as { results: Array<{ ok: boolean }> };
    expect(body.results[0]!.ok).toBe(true);
  });

  it("超时与网络错误分别给出原因", async () => {
    const timeout = await makeApp(
      stubFetch(() => ({ throwName: "TimeoutError", message: "timeout" })),
    );
    const tRes = await timeout.req("/api/lives/check-lines", {
      method: "POST",
      body: JSON.stringify({ urls: [{ url: "http://a.example.com/1.m3u8" }] }),
    });
    const tBody = (await tRes.json()) as { results: Array<{ ok: boolean; reason: string }> };
    expect(tBody.results[0]).toMatchObject({ ok: false });
    expect(tBody.results[0]!.reason).toMatch(/超时/);

    const netErr = await makeApp(
      stubFetch(() => ({ throwName: "TypeError", message: "fetch failed" })),
    );
    const nRes = await netErr.req("/api/lives/check-lines", {
      method: "POST",
      body: JSON.stringify({ urls: [{ url: "http://a.example.com/1.m3u8" }] }),
    });
    const nBody = (await nRes.json()) as { results: Array<{ ok: boolean; reason: string }> };
    expect(nBody.results[0]).toMatchObject({ ok: false, reason: "fetch failed" });
  });

  it("非法地址不发起探测，回报非法原因", async () => {
    const { req } = await makeApp(stubFetch(() => ({ status: 200 })));
    const res = await req("/api/lives/check-lines", {
      method: "POST",
      body: JSON.stringify({ urls: ["not-a-url", { name: "缺地址" }, "ftp://x.example.com/a"] }),
    });
    const body = (await res.json()) as { results: Array<{ ok: boolean; reason: string }> };
    expect(body.results).toHaveLength(3);
    expect(body.results.every((r) => r.ok === false && r.reason === "非法地址")).toBe(true);
  });

  it("校验入参：缺 urls 与超上限均返回 400", async () => {
    const { req } = await makeApp();
    const missing = await req("/api/lives/check-lines", {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(missing.status).toBe(400);
    const tooMany = await req("/api/lives/check-lines", {
      method: "POST",
      body: JSON.stringify({
        urls: Array.from({ length: 101 }, (_, i) => `http://a.example.com/${i}.m3u8`),
      }),
    });
    expect(tooMany.status).toBe(400);
  });

  it("纯探测不落库：检测前后频道库不变", async () => {
    const { req } = await makeApp(stubFetch(() => ({ status: 200 })));
    const before = (await (await req("/api/lives")).json()) as { items: unknown[] };
    await req("/api/lives/check-lines", {
      method: "POST",
      body: JSON.stringify({ urls: [{ url: "http://a.example.com/1.m3u8" }] }),
    });
    const after = (await (await req("/api/lives")).json()) as { items: unknown[] };
    expect(after.items).toEqual(before.items);
  });
});
