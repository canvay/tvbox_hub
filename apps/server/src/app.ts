import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { asc, eq } from "drizzle-orm";
import {
  buildRepoConfig,
  type PingResponse,
  type SiteType,
} from "@tvbox-hub/shared";
import {
  createAuthService,
  SESSION_COOKIE,
  type AuthConfig,
  type AuthService,
} from "./auth/index.js";
import { requireAuth } from "./auth/middleware.js";
import type { AppDatabase } from "./db/index.js";
import { parses, sites } from "./db/schema.js";
import { registerSiteRoutes } from "./routes/sites.js";
import { registerConfigVersionRoutes } from "./routes/config-versions.js";
import { buildEnabledTxt, registerLiveRoutes } from "./routes/lives.js";
import { registerParseRoutes } from "./routes/parses.js";

export interface CreateAppOptions {
  /** 提供时启用登录鉴权；缺省时全部 API 不设防（供最小冒烟测试使用） */
  auth?: AuthConfig;
  /** 提供时挂载业务路由（站点管理等）；缺省时仅有 ping 与鉴权端点 */
  db?: AppDatabase;
  /** 注入 fetch（测活上游请求；测试用 stub 替代） */
  fetchFn?: typeof fetch;
}

/**
 * 组装 Hono 应用。与启动入口分离，测试可以直接对返回的 app 实例
 * 用 app.request() 发内存请求（本项目的唯一测试 seam）。
 */
export function createApp(options: CreateAppOptions = {}) {
  const app = new Hono();

  // 公开：健康检查端点（管理后台用它判断服务端是否可达）
  app.get("/api/ping", (c) => {
    const body: PingResponse = {
      status: "ok",
      serverTime: new Date().toISOString(),
    };
    return c.json(body);
  });

  let auth: AuthService | null = null;
  if (options.auth) {
    auth = createAuthService(options.auth);

    // 会话校验中间件：公开前缀（ping/auth/config）放行，其余 401
    app.use("/api/*", requireAuth(auth));

    app.post("/api/auth/login", async (c) => {
      if (!auth!.configured) {
        return c.json(
          { error: "管理员账号未配置，请在服务端环境变量中设置 ADMIN_USERNAME / ADMIN_PASSWORD" },
          503,
        );
      }
      const body = await c.req
        .json<{ username?: string; password?: string }>()
        .catch(() => null);
      if (!body?.username || !body?.password) {
        return c.json({ error: "请提供用户名和密码" }, 400);
      }
      const token = await auth!.login(body.username, body.password);
      if (!token) {
        return c.json({ error: "用户名或密码错误" }, 401);
      }
      // secure: false —— 家庭内网走 http，HTTPS 部署时再打开
      setCookie(c, SESSION_COOKIE, token, {
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
        maxAge: auth!.ttlSeconds,
      });
      return c.json({ ok: true });
    });

    app.get("/api/auth/me", async (c) => {
      const token = getCookie(c, SESSION_COOKIE);
      const payload = token ? await auth!.verifySession(token) : null;
      if (!payload) {
        return c.json({ error: "未登录或会话已过期" }, 401);
      }
      return c.json({ username: payload.sub });
    });

    app.post("/api/auth/logout", (c) => {
      // 置空并立即过期，浏览器随即删除 cookie
      setCookie(c, SESSION_COOKIE, "", {
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
        maxAge: 0,
      });
      return c.json({ ok: true });
    });
  }

  if (options.db) {
    // 业务路由：挂载在鉴权中间件之后，全部受登录保护
    registerSiteRoutes(app, options.db, { fetchFn: options.fetchFn });
    registerConfigVersionRoutes(app, options.db);
    registerLiveRoutes(app, options.db);
    registerParseRoutes(app, options.db);

    // 直播 txt 公开输出（TVBox lives 指向的地址）
    app.get("/api/config/live.txt", async (c) => {
      const txt = await buildEnabledTxt(options.db!.db);
      return c.text(txt);
    });

    // TVBox 单仓配置输出（公开路径，见鉴权中间件白名单）。
    // 仅包含启用站点；有启用的直播频道时 lives 指向 live.txt。
    app.get("/api/config/repo.json", async (c) => {
      const { db } = options.db!;
      const rows = await db
        .select()
        .from(sites)
        .where(eq(sites.enabled, true))
        .orderBy(asc(sites.id));
      const liveTxt = await buildEnabledTxt(options.db!.db);
      const lives = liveTxt.trim()
        ? [{ name: "直播", type: 0, url: new URL("/api/config/live.txt", c.req.url).href }]
        : [];
      // 启用的解析器进入 parses（type 2 聚合解析的 url 可以是 Serial/Demo 等特殊值）
      const parseRows = await db
        .select()
        .from(parses)
        .where(eq(parses.enabled, true))
        .orderBy(asc(parses.id));
      return c.json(
        buildRepoConfig({
          sites: rows.map((r) => ({
            id: r.id,
            name: r.name,
            type: r.type as SiteType,
            url: r.url,
          })),
          lives,
          parses: parseRows.map((p) => ({ name: p.name, type: p.type, url: p.url })),
        }),
      );
    });

    // TVBox 单仓配置输出（公开路径，见鉴权中间件白名单）。
    // 仅包含启用站点；wallpaper/版本快照在后续票中叠加。
    app.get("/api/config/repo.json", async (c) => {
      const { db } = options.db!;
      const rows = await db
        .select()
        .from(sites)
        .where(eq(sites.enabled, true))
        .orderBy(asc(sites.id));
      return c.json(
        buildRepoConfig({
          sites: rows.map((r) => ({
            id: r.id,
            name: r.name,
            type: r.type as SiteType,
            url: r.url,
          })),
        }),
      );
    });
  }

  return app;
}
