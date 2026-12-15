import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db/index.js";
import { adminCredentials } from "../db/schema.js";

/**
 * 管理员凭据存储：账号密码的真相源是数据库单例行，环境变量只负责首次播种。
 * 密码以 scrypt 加盐哈希落库，任何路径都不存明文；读取始终查库，
 * 保证凭据在设置页更新后下一次登录/会话校验立即生效（票 36 用版本号踢会话）。
 */

export const DEFAULT_ADMIN_USERNAME = "admin";
export const DEFAULT_ADMIN_PASSWORD = "admin123";

const SCRYPT_KEYLEN = 64;

export interface CredentialRecord {
  username: string;
  passwordHash: string;
  /** 密码是否仍为默认值 admin123（只改用户名不清除） */
  isDefault: boolean;
  /** 凭据版本号，账密变更时递增 */
  version: number;
}

/** 凭据读写接口：认证服务只依赖它，不直接持有账号密码 */
export interface CredentialStore {
  get(): Promise<CredentialRecord | null>;
  /** 更新账号密码：写入哈希、递增版本号；返回新版本号 */
  update(next: { username: string; password: string }): Promise<number>;
}

/** 生成 `scrypt$<salt>$<hash>` 格式的加盐哈希 */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

/** 校验明文密码与存储哈希是否匹配；格式异常一律判失败 */
export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  if (expected.length !== SCRYPT_KEYLEN) return false;
  const actual = scryptSync(password, salt, SCRYPT_KEYLEN);
  return timingSafeEqual(expected, actual);
}

/** 无数据库时的内存凭据（测试接缝）：播种值与环境变量一致，密码先做哈希 */
export function createStaticCredentialStore(
  username?: string,
  password?: string,
): CredentialStore {
  const user = username?.trim() || DEFAULT_ADMIN_USERNAME;
  // 空字符串（compose 未填时传入）等同未配置，回退到默认密码
  const pass = password || DEFAULT_ADMIN_PASSWORD;
  const record: CredentialRecord = {
    username: user,
    passwordHash: hashPassword(pass),
    isDefault: pass === DEFAULT_ADMIN_PASSWORD,
    version: 1,
  };
  return {
    get: async () => record,
    update: async (next) => {
      record.username = next.username;
      record.passwordHash = hashPassword(next.password);
      record.isDefault = next.password === DEFAULT_ADMIN_PASSWORD;
      record.version += 1;
      return record.version;
    },
  };
}

/** 数据库凭据读取：每次查库，凭据变更后立即可见 */
export function createDbCredentialStore(db: AppDatabase["db"]): CredentialStore {
  return {
    get: async () => {
      const row = db
        .select()
        .from(adminCredentials)
        .where(eq(adminCredentials.id, 1))
        .get();
      if (!row) return null;
      return {
        username: row.username,
        passwordHash: row.passwordHash,
        isDefault: row.isDefault,
        version: row.version,
      };
    },
    update: async (next) => {
      const row = db
        .select()
        .from(adminCredentials)
        .where(eq(adminCredentials.id, 1))
        .get();
      const version = (row?.version ?? 0) + 1;
      db.update(adminCredentials)
        .set({
          username: next.username,
          passwordHash: hashPassword(next.password),
          isDefault: next.password === DEFAULT_ADMIN_PASSWORD,
          version,
          updatedAt: new Date(),
        })
        .where(eq(adminCredentials.id, 1))
        .run();
      return version;
    },
  };
}

/**
 * 首次播种：库里已有凭据则原样保留（环境变量之后不再覆盖）。
 * 播种值的优先级：传入的环境变量 > 默认 admin/admin123。
 * 同步执行以便应用组装入口（createApp）在返回前完成播种。
 */
export function seedAdminCredentials(
  db: AppDatabase["db"],
  opts: { username?: string; password?: string },
): void {
  const existing = db
    .select()
    .from(adminCredentials)
    .where(eq(adminCredentials.id, 1))
    .get();
  if (existing) return;

  const username = opts.username?.trim() || DEFAULT_ADMIN_USERNAME;
  const password = opts.password || DEFAULT_ADMIN_PASSWORD;
  const now = new Date();
  db.insert(adminCredentials)
    .values({
      id: 1,
      username,
      passwordHash: hashPassword(password),
      isDefault: password === DEFAULT_ADMIN_PASSWORD,
      version: 1,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

/**
 * 显式重置（RESET_ADMIN=1）：用环境变量账密覆盖库中凭据，并递增版本号踢掉旧会话。
 * 仅当开关打开且环境变量账密齐全时生效；开关关闭时此函数不调用。
 */
export function resetAdminCredentials(
  db: AppDatabase["db"],
  opts: { username?: string; password?: string },
): boolean {
  const username = opts.username?.trim();
  const password = opts.password;
  if (!username || !password) return false;

  const row = db
    .select()
    .from(adminCredentials)
    .where(eq(adminCredentials.id, 1))
    .get();
  const version = (row?.version ?? 0) + 1;
  const values = {
    username,
    passwordHash: hashPassword(password),
    isDefault: password === DEFAULT_ADMIN_PASSWORD,
    version,
    updatedAt: new Date(),
  };
  if (row) {
    db.update(adminCredentials).set(values).where(eq(adminCredentials.id, 1)).run();
  } else {
    db.insert(adminCredentials)
      .values({ ...values, id: 1, createdAt: new Date() })
      .run();
  }
  return true;
}
