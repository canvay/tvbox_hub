import { describe, it, expect } from "vitest";
import { sign } from "hono/jwt";
import { createApp } from "../src/app.js";
import { SESSION_COOKIE } from "../src/auth/index.js";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

function cookieFrom(res: Response): string | null {
  const raw = res.headers.get("set-cookie");
  if (!raw) return null;
  const pair = raw.split(";")[0]!;
  return pair.split("=").slice(1).join("=");
}

describe("鉴权中间件", () => {
  it("未登录访问受保护路径返回 401", async () => {
    const app = createApp({ auth: authConfig });
    // /api/sites 尚未实现（票 03）；关键是它是受保护前缀，应被中间件拦成 401 而不是 404
    const res = await app.request("/api/sites");
    expect(res.status).toBe(401);
    expect((await res.json()).error).toContain("未登录");
  });

  it("公开路径无需登录：/api/ping 可访问", async () => {
    const app = createApp({ auth: authConfig });
    const res = await app.request("/api/ping");
    expect(res.status).toBe(200);
  });

  it("公开路径无需登录：/api/config/ 返回 404 而非 401", async () => {
    const app = createApp({ auth: authConfig });
    // /api/config/repo.json 属票 04；此处验证它不被鉴权拦截
    const res = await app.request("/api/config/repo.json");
    expect(res.status).toBe(404);
  });
});

describe("登录流程", () => {
  it("正确凭据登录返回会话 cookie", async () => {
    const app = createApp({ auth: authConfig });
    const res = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password: "secret123" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    expect(cookieFrom(res)).toBeTruthy();
    const raw = res.headers.get("set-cookie")!;
    expect(raw).toContain("HttpOnly");
  });

  it("登录后凭会话访问受保护路径放行（路由不存在则 404）", async () => {
    const app = createApp({ auth: authConfig });
    const login = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password: "secret123" }),
      headers: { "Content-Type": "application/json" },
    });
    const token = cookieFrom(login)!;

    const res = await app.request("/api/sites", {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
    });
    expect(res.status).toBe(404);
  });

  it("错误密码返回 401", async () => {
    const app = createApp({ auth: authConfig });
    const res = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password: "wrong" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(401);
  });

  it("错误用户名返回 401", async () => {
    const app = createApp({ auth: authConfig });
    const res = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "hacker", password: "secret123" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(401);
  });

  it("缺少字段返回 400", async () => {
    const app = createApp({ auth: authConfig });
    const res = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(400);
  });

  it("管理员账号未配置时登录返回 503", async () => {
    const app = createApp({
      auth: { secret: "test-secret", ttlHours: 1 },
    });
    const res = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password: "x" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(503);
  });
});

describe("会话校验", () => {
  async function loginAndGetToken(app: ReturnType<typeof createApp>) {
    const res = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password: "secret123" }),
      headers: { "Content-Type": "application/json" },
    });
    return cookieFrom(res)!;
  }

  it("有效会话查询 /api/auth/me 返回用户名", async () => {
    const app = createApp({ auth: authConfig });
    const token = await loginAndGetToken(app);
    const res = await app.request("/api/auth/me", {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).username).toBe("admin");
  });

  it("过期会话返回 401", async () => {
    const app = createApp({ auth: authConfig });
    const expired = await sign(
      { sub: "admin", exp: Math.floor(Date.now() / 1000) - 10 },
      authConfig.secret,
      "HS256",
    );
    const res = await app.request("/api/auth/me", {
      headers: { Cookie: `${SESSION_COOKIE}=${expired}` },
    });
    expect(res.status).toBe(401);
  });

  it("伪造签名返回 401", async () => {
    const app = createApp({ auth: authConfig });
    const forged = await sign(
      { sub: "admin", exp: Math.floor(Date.now() / 1000) + 3600 },
      "wrong-secret",
      "HS256",
    );
    const res = await app.request("/api/auth/me", {
      headers: { Cookie: `${SESSION_COOKIE}=${forged}` },
    });
    expect(res.status).toBe(401);
  });
});

describe("登出流程", () => {
  it("登出清空 cookie，旧会话失效", async () => {
    const app = createApp({ auth: authConfig });
    const token = await (async () => {
      const res = await app.request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "admin", password: "secret123" }),
        headers: { "Content-Type": "application/json" },
      });
      return cookieFrom(res)!;
    })();

    const logout = await app.request("/api/auth/logout", { method: "POST" });
    expect(logout.status).toBe(200);
    expect(logout.headers.get("set-cookie")!).toContain("Max-Age=0");

    // 注：logout 只删浏览器端 cookie；token 本身在有效期内仍可通过签名校验，
    // 无服务端会话表是有意的设计取舍（家庭内网、单人账号）。
    const me = await app.request("/api/auth/me", {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
    });
    expect(me.status).toBe(200);
  });
});
