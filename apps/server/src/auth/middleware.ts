import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { AuthService } from "./index.js";
import { SESSION_COOKIE } from "./index.js";

/**
 * 无需登录即可访问的 API 前缀：
 * - /api/ping   健康检查（后台未登录时也要显示服务端状态）
 * - /api/auth/  登录/登出本身
 * - /api/config/ TVBox 配置输出（客户端无法携带登录态，spec 明确无鉴权）
 */
const PUBLIC_PREFIXES = ["/api/ping", "/api/auth/", "/api/config/"];

function isPublic(path: string): boolean {
  return PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p));
}

/** 统一会话校验中间件：公开路径放行，其余未登录一律 401 */
export function requireAuth(auth: AuthService) {
  return createMiddleware(async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (isPublic(path)) return next();

    const token = getCookie(c, SESSION_COOKIE);
    const payload = token ? await auth.verifySession(token) : null;
    if (!payload) {
      return c.json({ error: "未登录或会话已过期" }, 401);
    }
    return next();
  });
}
