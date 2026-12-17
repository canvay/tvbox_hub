import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate as drizzleMigrate } from "drizzle-orm/better-sqlite3/migrator";

/**
 * 创建应用数据库连接。
 * 生产环境传入数据库文件路径；测试传入 ":memory:"，每个调用得到独立隔离的内存库。
 * 传 ":memory:" 时禁用 WAL，避免内存库上无效的日志模式。
 */
export interface AppDatabase {
  /** better-sqlite3 原始连接，便于在测试中做底层断言 */
  sqlite: Database.Database;
  /** drizzle 实例，业务代码一律通过它访问数据 */
  db: ReturnType<typeof drizzle>;
}

export function createDb(path: string): AppDatabase {
  // 文件数据库：确保父目录存在，否则 better-sqlite3 打开失败
  if (path !== ":memory:") {
    mkdirSync(dirname(resolve(path)), { recursive: true });
  }
  const sqlite = new Database(path);
  if (path !== ":memory:") {
    sqlite.pragma("journal_mode = WAL");
  }
  // 外键约束在 SQLite 里默认关闭，显式打开
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite);
  return { sqlite, db };
}

/**
 * 迁移目录的默认路径：按模块自身位置解析，
 * src（开发/测试）与 dist（生产构建）两种布局下都指向 apps/server/drizzle。
 */
export const defaultMigrationsFolder = fileURLToPath(
  new URL("../../drizzle", import.meta.url),
);

/**
 * 执行 drizzle 迁移（幂等，已应用的迁移自动跳过）。
 * 涉及表重建（如删除带外键的列）时需在事务内 DROP 原表，SQLite 在 foreign_keys=ON 下
 * 会级联清空子表；迁移期间临时关闭外键，结束后恢复，子表数据与外键定义均保留。
 */
export function migrateDb({ sqlite, db }: AppDatabase, folder = defaultMigrationsFolder) {
  const fk = sqlite.pragma("foreign_keys", { simple: true }) as number;
  sqlite.pragma("foreign_keys = OFF");
  try {
    drizzleMigrate(db, { migrationsFolder: folder });
  } finally {
    if (fk) sqlite.pragma("foreign_keys = ON");
  }
}
