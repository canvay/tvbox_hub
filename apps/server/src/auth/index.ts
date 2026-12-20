import { sign, verify } from "hono/jwt";
import { timingSafeEqual } from "node:crypto";
import {
  createStaticCredentialStore,
  verifyPassword,
  type CredentialStore,
} from "./credentials.js";

/** 会话 cookie 名 */
export const SESSION_COOKIE = "tvbox_hub_session";

export interface AuthConfig {
  /** 管理员用户名（播种用；未提供时用默认 admin） */
  username?: string;
  /** 管理员密码（播种用；未提供时用默认 admin123） */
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
  /** 签发时的凭据版本号；账密变更后旧会话随即失效 */
  ver: number;
  /** 兼容 hono/jwt 的 JWTPayload 索引签名 */
  [key: string]: unknown;
}

/** 更新账密的校验与写入结果 */
export type UpdateCredentialResult = { ok: true; version: number } | { ok: false; error: string };

export interface AuthService {
  /** 校验用户名密码，成功返回签名的会话 token，失败返回 null */
  login(username: string, password: string): Promise<string | null>;
  /** 校验当前密码后更新账号密码；成功后版本号递增 */
  updateCredentials(
    currentPassword: string,
    username: string,
    password: string,
  ): Promise<UpdateCredentialResult>;
  /** 校验会话 token（含过期检查），无效返回 null */
  verifySession(token: string): Promise<SessionPayload | null>;
  /** 当前密码是否仍为默认值 admin123（供登录页提示，不暴露用户名/哈希） */
  usingDefaultPassword(): Promise<boolean>;
  /** 当前账号信息（只读，不含密码/哈希），供设置页回填 */
  getAccount(): Promise<{ username: string; isDefault: boolean } | null>;
  /** 会话时长（秒），供 cookie maxAge 使用 */
  ttlSeconds: number;
}

/**
 * 会话采用 JWT（HS256）签名 cookie：无服务端会话表，过期时间在 payload 内，
 * 密钥泄露前无法伪造。家庭内网场景下这是安全与简单度的平衡点。
 *
 * 凭据来源由 credentialStore 决定：生产走数据库，未注入时退回静态配置
 * （既有测试接缝，无需数据库即可验证登录流程）。两种路径密码都只比对哈希。
 */
export function createAuthService(
  config: AuthConfig,
  credentialStore?: CredentialStore,
): AuthService {
  const { secret, ttlHours } = config;
  const ttlSeconds = ttlHours * 3600;
  const store = credentialStore ?? createStaticCredentialStore(config.username, config.password);

  // 常数时间比较，避免时序侧信道；长度不等直接判负
  function safeEqual(a: string, b: string): boolean {
    const ab = new TextEncoder().encode(a);
    const bb = new TextEncoder().encode(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  }

  async function login(u: string, p: string): Promise<string | null> {
    const record = await store.get();
    if (!record) return null;
    // 用户名常数时间比较，密码只比对 scrypt 哈希
    const userOk = safeEqual(u, record.username);
    const passOk = verifyPassword(p, record.passwordHash);
    if (!userOk || !passOk) return null;
    const payload: SessionPayload = {
      sub: u,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
      ver: record.version,
    };
    return sign(payload, secret, "HS256");
  }

  async function updateCredentials(
    currentPassword: string,
    username: string,
    password: string,
  ): Promise<UpdateCredentialResult> {
    const record = await store.get();
    if (!record) return { ok: false, error: "凭据不存在" };
    if (!verifyPassword(currentPassword, record.passwordHash)) {
      return { ok: false, error: "当前密码错误" };
    }
    const version = await store.update({ username, password });
    return { ok: true, version };
  }

  async function verifySession(token: string): Promise<SessionPayload | null> {
    try {
      const payload = (await verify(token, secret, "HS256")) as unknown as SessionPayload;
      // 凭据版本号不一致即视为失效（账密变更后旧会话全部登出）
      const record = await store.get();
      if (!record || payload.ver !== record.version) return null;
      return payload;
    } catch {
      // 签名不符或已过期
      return null;
    }
  }

  async function usingDefaultPassword(): Promise<boolean> {
    const record = await store.get();
    return record?.isDefault ?? false;
  }

  async function getAccount(): Promise<{ username: string; isDefault: boolean } | null> {
    const record = await store.get();
    return record ? { username: record.username, isDefault: record.isDefault } : null;
  }

  return {
    login,
    updateCredentials,
    verifySession,
    usingDefaultPassword,
    getAccount,
    ttlSeconds,
  };
}
