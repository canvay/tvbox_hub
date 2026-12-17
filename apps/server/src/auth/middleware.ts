import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { AuthService } from "./index.js";
import { SESSION_COOKIE } from "./index.js";

/**
 * 无需登录即可访问的 API：
 * - 前缀 /api/ping  健康检查（后台未登录时也要显示服务端状态）
 * - 前缀 /api/auth/ 登录/登出本身
 * - 前缀 /api/config/p/ —— 自定义方案输出 /api/config/p/{slug}.json|.txt（票 14）
 * - 精确路径 /api/config/repo.json、/api/config/live.txt —— 默认方案输出（客户端无法携带登录态）
 * - 前缀 /api/live/s/ —— 直播订阅 TXT 地址（客户端无法携带登录态）
 * 注意：/api/config/ 其余子路径（版本管理等）与管理端点 /api/profiles/*、/api/live-subscriptions/* 受登录保护。
 */
const PUBLIC_PREFIXES = ["/api/ping", "/api/auth/", "/api/config/p/", "/api/live/s/"];
const PUBLIC_PATHS = ["/api/config/repo.json", "/api/config/live.txt"];

function isPublic(path: string): boolean {
  return (
    PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p)) ||
    PUBLIC_PATHS.includes(path)
  );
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
