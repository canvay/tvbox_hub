import { sign, verify } from "hono/jwt";
import { timingSafeEqual } from "node:crypto";

/** 会话 cookie 名 */
export const SESSION_COOKIE = "tvbox_hub_session";

export interface AuthConfig {
  /** 管理员用户名（环境变量注入；缺省时登录功能不可用） */
  username?: string;
  /** 管理员密码（环境变量注入；缺省时登录功能不可用） */
  password?: string;
  /** 会话签名密钥 */
  secret: string;
  /** 会话时长（小时） */
  ttlHours: number;
}

export interface SessionPayload {
  /** 登录的用户名 */
  sub: string;
  /** 过期时间（Unix 秒） */
  exp: number;
  /** 兼容 hono/jwt 的 JWTPayload 索引签名 */
  [key: string]: unknown;
}

export interface AuthService {
  /** 管理员账号是否已配置 */
  configured: boolean;
  /** 校验用户名密码，成功返回签名的会话 token，失败返回 null */
  login(username: string, password: string): Promise<string | null>;
  /** 校验会话 token（含过期检查），无效返回 null */
  verifySession(token: string): Promise<SessionPayload | null>;
  /** 会话时长（秒），供 cookie maxAge 使用 */
  ttlSeconds: number;
}

/**
 * 会话采用 JWT（HS256）签名 cookie：无服务端会话表，过期时间在 payload 内，
 * 密钥泄露前无法伪造。家庭内网场景下这是安全与简单度的平衡点。
 */
export function createAuthService(config: AuthConfig): AuthService {
  const { username, password, secret, ttlHours } = config;
  const configured = Boolean(username && password);
  const ttlSeconds = ttlHours * 3600;

  // 常数时间比较，避免时序侧信道；长度不等直接判负
  function safeEqual(a: string, b: string): boolean {
    const ab = new TextEncoder().encode(a);
    const bb = new TextEncoder().encode(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  }

  async function login(u: string, p: string): Promise<string | null> {
    if (!configured) return null;
    // 用户名与密码都参与常数时间比较
    const userOk = safeEqual(u, username!);
    const passOk = safeEqual(p, password!);
    if (!userOk || !passOk) return null;
    const payload: SessionPayload = {
      sub: u,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
    return sign(payload, secret, "HS256");
  }

  async function verifySession(token: string): Promise<SessionPayload | null> {
    try {
      const payload = await verify(token, secret, "HS256");
      return payload as unknown as SessionPayload;
    } catch {
      // 签名不符或已过期
      return null;
    }
  }

  return { configured, login, verifySession, ttlSeconds };
}
