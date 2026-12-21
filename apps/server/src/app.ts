import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { serveStatic } from "@hono/node-server/serve-static";
import { Scalar } from "@scalar/hono-api-reference";
import { existsSync } from "node:fs";
import { asc, eq } from "drizzle-orm";
import { type PingResponse } from "@tvbox-hub/shared";
import {
  createAuthService,
  SESSION_COOKIE,
  type AuthConfig,
  type AuthService,
} from "./auth/index.js";
import {
  createDbCredentialStore,
  resetAdminCredentials,
  seedAdminCredentials,
  type CredentialStore,
} from "./auth/credentials.js";
import { requireAuth } from "./auth/middleware.js";
import type { AppDatabase } from "./db/index.js";
import { liveSubscriptionGroups, liveSubscriptions, profiles } from "./db/schema.js";
import { registerSiteRoutes } from "./routes/sites.js";
import { registerResourceSiteRoutes } from "./routes/resource-sites.js";
import { registerConfigVersionRoutes } from "./routes/config-versions.js";
import { buildTxtFromGroups, registerLiveRoutes } from "./routes/lives.js";
import { registerLiveSubscriptionRoutes } from "./routes/live-subscriptions.js";
import { registerExternalLiveSourceRoutes } from "./routes/external-live-sources.js";
import { registerParseRoutes } from "./routes/parses.js";
import { registerProfileRoutes } from "./routes/profiles.js";
import { registerSettingsPoolRoutes } from "./routes/settings-pools.js";
import { registerExternalConfigRoutes } from "./routes/external-configs.js";
import { registerSiteCheckRoutes } from "./routes/site-checks.js";
import { getDefaultProfile } from "./profiles/membership.js";
import { buildTxtForProfile, renderRepoConfig } from "./profiles/output.js";
import { openapiSpec } from "./openapi.js";

export interface CreateAppOptions {
  /** 提供时启用登录鉴权；缺省时全部 API 不设防（供最小冒烟测试使用） */
  auth?: AuthConfig;
  /** 提供时挂载业务路由（站点管理等）；缺省时仅有 ping 与鉴权端点 */
  db?: AppDatabase;
  /** 注入 fetch（检测上游请求；测试用 stub 替代） */
  fetchFn?: typeof fetch;
  /** 后台构建产物目录（生产/单镜像部署时托管；未提供或不存在则不挂静态路由） */
  staticDir?: string;
  /** RESET_ADMIN：启动时用环境变量账密强制重置库中凭据 */
  resetAdmin?: boolean;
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
    // 提供数据库时以数据库为凭据真相源：首次播种一次，之后环境变量不再覆盖。
    // 未提供数据库时退回静态配置（测试接缝）。
    let credentialStore: CredentialStore | undefined;
    if (options.db) {
      // 重置开关优先：仅当显式打开且 env 账密齐全时覆盖；否则正常播种（已有则不覆盖）
      const resetDone = options.resetAdmin
        ? resetAdminCredentials(options.db.db, options.auth)
        : false;
      if (!resetDone) seedAdminCredentials(options.db.db, options.auth);
      credentialStore = createDbCredentialStore(options.db.db);
    }
    auth = createAuthService(options.auth, credentialStore);

    // 会话校验中间件：公开前缀（ping/auth/config）放行，其余 401
    app.use("/api/*", requireAuth(auth));

    // 公开：登录页判断是否需要显示默认口令提示；只回布尔值，不暴露用户名/哈希
    app.get("/api/auth/status", async (c) => {
      return c.json({ usingDefaultPassword: await auth!.usingDefaultPassword() });
    });

    app.post("/api/auth/login", async (c) => {
      const body = await c.req.json<{ username?: string; password?: string }>().catch(() => null);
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
    registerResourceSiteRoutes(app, options.db, { fetchFn: options.fetchFn });
    registerSiteRoutes(app, options.db, { fetchFn: options.fetchFn });
    registerConfigVersionRoutes(app, options.db);
    registerLiveRoutes(app, options.db, { fetchFn: options.fetchFn });
    registerLiveSubscriptionRoutes(app, options.db);
    registerExternalLiveSourceRoutes(app, options.db, { fetchFn: options.fetchFn });
    registerParseRoutes(app, options.db);
    registerProfileRoutes(app, options.db);
    registerSettingsPoolRoutes(app, options.db, { fetchFn: options.fetchFn });
    registerExternalConfigRoutes(app, options.db, { fetchFn: options.fetchFn });
    registerSiteCheckRoutes(app, options.db, { fetchFn: options.fetchFn });

    // 账号设置（受登录保护）：读取当前账号信息 / 校验当前密码后更新账密
    if (auth) {
      app.get("/api/settings/account", async (c) => {
        const record = await auth!.getAccount();
        if (!record) return c.json({ error: "凭据不存在" }, 404);
        return c.json({ username: record.username, usingDefaultPassword: record.isDefault });
      });

      app.put("/api/settings/account", async (c) => {
        const body = await c.req
          .json<{ currentPassword?: string; username?: string; password?: string }>()
          .catch(() => null);
        const username = typeof body?.username === "string" ? body.username.trim() : "";
        const password = typeof body?.password === "string" ? body.password : "";
        if (!body?.currentPassword) {
          return c.json({ error: "请提供当前密码" }, 400);
        }
        if (username.length < 1 || username.length > 32) {
          return c.json({ error: "用户名须为 1~32 个字符" }, 400);
        }
        if (password.length < 8) {
          return c.json({ error: "密码至少 8 位" }, 400);
        }
        const result = await auth!.updateCredentials(body.currentPassword, username, password);
        if (!result.ok) return c.json({ error: result.error }, 401);
        return c.json({ ok: true, version: result.version });
      });
    }

    // 直播 txt 公开输出（TVBox lives 指向的地址）：
    // 内容 = 默认方案的成员频道，分组由频道成员派生
    app.get("/api/config/live.txt", async (c) => {
      const profile = await getDefaultProfile(options.db!.db);
      return c.text(await buildTxtForProfile(options.db!.db, profile.id));
    });

    // 直播订阅 TXT 地址（公开）：按 slug 找到订阅，按其组内顺序输出频道与线路。
    app.get("/api/live/s/:file", async (c) => {
      const { db } = options.db!;
      const match = c.req.param("file").match(/^([a-z0-9-]+)\.txt$/);
      if (!match) return c.json({ error: "订阅地址不存在" }, 404);
      const [sub] = await db
        .select()
        .from(liveSubscriptions)
        .where(eq(liveSubscriptions.slug, match[1]!));
      if (!sub) return c.json({ error: "订阅不存在" }, 404);
      const links = await db
        .select({ groupId: liveSubscriptionGroups.groupId })
        .from(liveSubscriptionGroups)
        .where(eq(liveSubscriptionGroups.subscriptionId, sub.id))
        .orderBy(asc(liveSubscriptionGroups.sortOrder), asc(liveSubscriptionGroups.groupId));
      return c.text(
        await buildTxtFromGroups(
          db,
          links.map((l) => l.groupId),
        ),
      );
    });

    // TVBox 单仓配置输出（公开路径，见鉴权中间件白名单）：
    // 默认方案地址固定（电视端零感知），渲染逻辑与自定义方案共用 renderRepoConfig
    app.get("/api/config/repo.json", async (c) => {
      const { db } = options.db!;
      const profile = await getDefaultProfile(db);
      const liveTxtUrl = new URL("/api/config/live.txt", c.req.url).href;
      return c.json(await renderRepoConfig(db, { profileId: profile.id, liveTxtUrl }));
    });

    // 自定义方案输出（票 14）：/api/config/p/{slug}.json|.txt
    // slug 校验在方案创建时完成；此处按文件名后缀分发，未知方案 404
    app.get("/api/config/p/:file", async (c) => {
      const { db } = options.db!;
      const file = c.req.param("file");
      const match = file.match(/^([a-z0-9-]+)\.(json|txt)$/);
      if (!match) return c.json({ error: "配置地址不存在" }, 404);
      const [, slug, ext] = match;
      const [profile] = await db.select().from(profiles).where(eq(profiles.slug, slug!));
      if (!profile) return c.json({ error: "方案不存在" }, 404);

      if (ext === "txt") {
        return c.text(await buildTxtForProfile(db, profile.id));
      }
      const liveTxtUrl = new URL(`/api/config/p/${slug}.txt`, c.req.url).href;
      return c.json(await renderRepoConfig(db, { profileId: profile.id, liveTxtUrl }));
    });
  }

  // 接口文档（票 23）：/docs 由 Scalar 渲染，/docs/openapi.json 提供规范。
  // 不挂在 /api 下，因此不受登录中间件拦截；试请求依赖同源 cookie。
  // 前端资源用仓库自带的 UMD 单文件（随 admin 静态产物托管），不依赖外网 CDN。
  app.route(
    "/docs",
    Scalar.serve({
      document: openapiSpec,
      pageTitle: "TVBox Hub API",
      cdn: "/scalar/standalone.min.js",
      bundle: false,
    }),
  );

  // 单镜像部署：同一服务端托管后台静态产物（开发时后台由 Vite 提供）
  // 目录不存在时跳过，避免本地未构建 admin 时报根路径错
  if (options.staticDir && existsSync(options.staticDir)) {
    app.use("/*", serveStatic({ root: options.staticDir }));
  }

  return app;
}
