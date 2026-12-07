import { serve } from "@hono/node-server";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { createApp } from "./app.js";
import { createDb, migrateDb } from "./db/index.js";

// 加载仓库根目录的 .env（不存在时忽略，环境变量也可由部署方直接注入）
try {
  process.loadEnvFile(resolve(process.cwd(), "../../.env"));
} catch {
  /* .env 不存在 */
}

const port = Number(process.env.PORT ?? 3100);

// 数据库文件路径：默认写入仓库根的 data/ 目录（已 gitignore），
// 测试环境用 ":memory:"
const dbPath = process.env.DB_PATH ?? "data/tvbox-hub.db";
const appDb = createDb(dbPath);
migrateDb(appDb);

// 管理员凭据：只从环境变量来，绝不硬编码。
// 未配置时登录端点会明确返回 503，其余功能不受影响。
const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
  console.warn("[auth] 未配置 ADMIN_USERNAME / ADMIN_PASSWORD，登录功能不可用");
}

// 会话签名密钥：未配置时每次启动随机生成（重启后旧会话全部失效），
// 配置后可跨重启保持会话
const SESSION_SECRET =
  process.env.SESSION_SECRET ?? randomBytes(32).toString("hex");
if (!process.env.SESSION_SECRET) {
  console.warn("[auth] 未配置 SESSION_SECRET，服务重启后所有会话将失效");
}

const SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS ?? 168);

const app = createApp({
  db: appDb,
  auth: {
    username: ADMIN_USERNAME,
    password: ADMIN_PASSWORD,
    secret: SESSION_SECRET,
    ttlHours: SESSION_TTL_HOURS,
  },
});

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`TVBox Hub 服务端已启动: http://localhost:${info.port}`);
  console.log(`数据库: ${dbPath}`);
});
