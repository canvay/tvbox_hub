import { describe, it, expect } from "vitest";
import { sign } from "hono/jwt";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { adminCredentials } from "../src/db/schema.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { hashPassword, verifyPassword } from "../src/auth/credentials.js";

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

/** 带数据库的 app：迁移 + 播种，返回请求函数与原始连接 */
function makeApp(
  seed: { username?: string; password?: string } = {},
  opts: { resetAdmin?: boolean } = {},
) {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({
    db: appDb,
    auth: { secret: "test-secret", ttlHours: 1, ...seed },
    resetAdmin: opts.resetAdmin,
  });
  const req = (path: string, init?: RequestInit) =>
    app.request(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  const login = (username: string, password: string) =>
    req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  return { app, appDb, req, login };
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

  it("未配置账密时不再 503，默认 admin/admin123 可登录", async () => {
    const app = createApp({ auth: { secret: "test-secret", ttlHours: 1 } });
    const res = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password: "admin123" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    expect(cookieFrom(res)).toBeTruthy();
  });
});

describe("登录页提示状态", () => {
  it("公开端点无需登录可访问，默认口令时 usingDefaultPassword 为 true", async () => {
    const { req } = makeApp();
    const res = await req("/api/auth/status");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ usingDefaultPassword: true });
    // 只回布尔值，不暴露用户名或哈希
    expect(Object.keys(await (await req("/api/auth/status")).json())).toEqual([
      "usingDefaultPassword",
    ]);
  });

  it("配置了账密时 usingDefaultPassword 为 false", async () => {
    const { req } = makeApp({ password: "s3cret-pass" });
    expect(await (await req("/api/auth/status")).json()).toEqual({
      usingDefaultPassword: false,
    });
  });
});

describe("凭据播种（数据库为真相源）", () => {
  it("全新数据库未配置账密时用默认 admin/admin123 播种", async () => {
    const { appDb, login } = makeApp();
    expect((await login("admin", "admin123")).status).toBe(200);
    expect((await login("admin", "secret123")).status).toBe(401);

    const row = appDb.db.select().from(adminCredentials).where(eq(adminCredentials.id, 1)).get();
    expect(row?.username).toBe("admin");
    expect(row?.isDefault).toBe(true);
    expect(row?.version).toBe(1);
  });

  it("环境变量为空字符串时等同未配置，回退默认账密", async () => {
    const { login } = makeApp({ username: "", password: "" });
    expect((await login("admin", "admin123")).status).toBe(200);
  });

  it("配置了账密时播种配置值，默认账密不可用", async () => {
    const { login } = makeApp({ username: "boss", password: "s3cret-pass" });
    expect((await login("boss", "s3cret-pass")).status).toBe(200);
    expect((await login("admin", "admin123")).status).toBe(401);
  });

  it("数据库已有账密后，环境变量与再次组装都不覆盖", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    // 首次播种 boss/s3cret-pass
    createApp({
      db: appDb,
      auth: { secret: "test-secret", ttlHours: 1, username: "boss", password: "s3cret-pass" },
    });
    // 换一套环境变量重新组装应用，凭据不应被改写
    const app2 = createApp({
      db: appDb,
      auth: { secret: "test-secret", ttlHours: 1, username: "other", password: "another-pass" },
    });
    const login = (username: string, password: string) =>
      app2.request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
        headers: { "Content-Type": "application/json" },
      });
    expect((await login("boss", "s3cret-pass")).status).toBe(200);
    expect((await login("other", "another-pass")).status).toBe(401);
  });

  it("密码只以加盐哈希落库，不存明文", async () => {
    const { appDb } = makeApp({ password: "plain-secret-123" });
    const row = appDb.db.select().from(adminCredentials).where(eq(adminCredentials.id, 1)).get();
    expect(row?.passwordHash).not.toContain("plain-secret-123");
    expect(row?.passwordHash).toMatch(/^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);

    // 哈希函数本身：同密码不同盐得到不同哈希，但都能校验通过
    const h1 = hashPassword("same-password");
    const h2 = hashPassword("same-password");
    expect(h1).not.toBe(h2);
    expect(verifyPassword("same-password", h1)).toBe(true);
    expect(verifyPassword("wrong-password", h1)).toBe(false);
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

describe("账号设置（设置页接口）", () => {
  /** 带数据库的已登录 app：默认账密登录并取回 cookie */
  async function loggedInApp() {
    const base = makeApp();
    const login = await base.login("admin", "admin123");
    const cookie = cookieFrom(login)!;
    const authReq = (path: string, init?: RequestInit) =>
      base.req(path, {
        ...init,
        headers: { Cookie: `${SESSION_COOKIE}=${cookie}`, ...init?.headers },
      });
    return { ...base, cookie, authReq };
  }

  it("未登录读取/修改账号返回 401", async () => {
    const { req } = makeApp();
    expect((await req("/api/settings/account")).status).toBe(401);
    expect(
      (
        await req("/api/settings/account", {
          method: "PUT",
          body: JSON.stringify({
            currentPassword: "admin123",
            username: "admin",
            password: "new-password",
          }),
        })
      ).status,
    ).toBe(401);
  });

  it("读取账号只返回用户名与默认口令标记，不含密码/哈希", async () => {
    const { authReq } = await loggedInApp();
    const res = await authReq("/api/settings/account");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ username: "admin", usingDefaultPassword: true });
  });

  it("当前密码错误时不修改，返回 401", async () => {
    const { authReq, login } = await loggedInApp();
    const res = await authReq("/api/settings/account", {
      method: "PUT",
      body: JSON.stringify({
        currentPassword: "wrong",
        username: "admin",
        password: "new-password",
      }),
    });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toContain("当前密码");
    // 原密码仍可登录，新密码不可用
    expect((await login("admin", "admin123")).status).toBe(200);
    expect((await login("admin", "new-password")).status).toBe(401);
  });

  it("校验规则：用户名 1~32 位、新密码至少 8 位", async () => {
    const { authReq } = await loggedInApp();
    const put = (username: string, password: string) =>
      authReq("/api/settings/account", {
        method: "PUT",
        body: JSON.stringify({ currentPassword: "admin123", username, password }),
      });
    expect((await put("", "new-password")).status).toBe(400);
    expect((await put("x".repeat(33), "new-password")).status).toBe(400);
    expect((await put("admin", "short")).status).toBe(400);
  });

  it("修改成功后旧会话立即失效，新账密可登录，默认标记清除", async () => {
    const { authReq, login, req } = await loggedInApp();
    const res = await authReq("/api/settings/account", {
      method: "PUT",
      body: JSON.stringify({
        currentPassword: "admin123",
        username: "boss",
        password: "s3cret-pass",
      }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).version).toBe(2);

    // 旧 cookie 立即 401（版本号不匹配）
    expect((await authReq("/api/auth/me")).status).toBe(401);
    expect((await authReq("/api/settings/account")).status).toBe(401);

    // 旧账密失效，新账密可登录
    expect((await login("admin", "admin123")).status).toBe(401);
    const loginRes = await login("boss", "s3cret-pass");
    expect(loginRes.status).toBe(200);
    const newCookie = cookieFrom(loginRes)!;

    // 用新 cookie 读账号：用户名已更新，默认口令标记已清除
    const me = await req("/api/settings/account", {
      headers: { Cookie: `${SESSION_COOKIE}=${newCookie}` },
    });
    expect(await me.json()).toEqual({ username: "boss", usingDefaultPassword: false });
  });

  it("仅改用户名不改密码时，默认口令标记保持", async () => {
    const { authReq, login, req } = await loggedInApp();
    const res = await authReq("/api/settings/account", {
      method: "PUT",
      body: JSON.stringify({ currentPassword: "admin123", username: "boss", password: "admin123" }),
    });
    expect(res.status).toBe(200);
    const loginRes = await login("boss", "admin123");
    expect(loginRes.status).toBe(200);
    const newCookie = cookieFrom(loginRes)!;
    const me = await req("/api/settings/account", {
      headers: { Cookie: `${SESSION_COOKIE}=${newCookie}` },
    });
    expect(await me.json()).toEqual({ username: "boss", usingDefaultPassword: true });
  });
});

describe("RESET_ADMIN 重置", () => {
  it("重置开关打开且账密齐全时，覆盖库中凭据并递增版本号", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    // 初始播种默认账密
    createApp({ db: appDb, auth: { secret: "test-secret", ttlHours: 1 } });
    // RESET_ADMIN=1 + env 账密组装，覆盖
    const app2 = createApp({
      db: appDb,
      auth: {
        secret: "test-secret",
        ttlHours: 1,
        username: "reset-user",
        password: "reset-pass-2026",
      },
      resetAdmin: true,
    });
    const row = appDb.db.select().from(adminCredentials).where(eq(adminCredentials.id, 1)).get();
    expect(row?.username).toBe("reset-user");
    expect(row?.version).toBe(2);
    expect(verifyPassword("reset-pass-2026", row!.passwordHash)).toBe(true);

    const login = (username: string, password: string) =>
      app2.request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
        headers: { "Content-Type": "application/json" },
      });
    expect((await login("reset-user", "reset-pass-2026")).status).toBe(200);
    expect((await login("admin", "admin123")).status).toBe(401);
  });

  it("开关关闭时 env 账密不覆盖库中凭据", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    createApp({
      db: appDb,
      auth: {
        secret: "test-secret",
        ttlHours: 1,
        username: "keep-user",
        password: "keep-pass-2026",
      },
    });
    const app2 = createApp({
      db: appDb,
      auth: { secret: "test-secret", ttlHours: 1, username: "other", password: "other-pass" },
      // 未打开 RESET_ADMIN
    });
    const row = appDb.db.select().from(adminCredentials).where(eq(adminCredentials.id, 1)).get();
    expect(row?.username).toBe("keep-user");
    expect(row?.version).toBe(1);
    void app2;
  });

  it("开关打开但账密不全时不重置", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    createApp({ db: appDb, auth: { secret: "test-secret", ttlHours: 1 } });
    const app2 = createApp({
      db: appDb,
      auth: { secret: "test-secret", ttlHours: 1, username: "partial" },
      resetAdmin: true,
    });
    const row = appDb.db.select().from(adminCredentials).where(eq(adminCredentials.id, 1)).get();
    expect(row?.username).toBe("admin");
    expect(row?.version).toBe(1);
    expect(
      (
        await app2.request("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username: "admin", password: "admin123" }),
          headers: { "Content-Type": "application/json" },
        })
      ).status,
    ).toBe(200);
  });
});
