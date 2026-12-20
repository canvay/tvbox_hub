import { serve } from "@hono/node-server";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { createDb, migrateDb } from "./db/index.js";
import { checkAllResourceSites } from "./routes/resource-sites.js";

// 加载仓库根目录的 .env（不存在时忽略，环境变量也可由部署方直接注入）
try {
  process.loadEnvFile(resolve(process.cwd(), "../../.env"));
} catch {
  /* .env 不存在 */
}

const port = Number(process.env.PORT ?? 3100);

// 数据库文件路径：默认写入仓库根的 data/ 目录（已 gitignore）。
// 按模块自身位置解析仓库根（src 与 dist 布局均上跳两级到 apps/server，再上跳一级），
// 不依赖进程 cwd——否则 pnpm dev（cwd=apps/server）与手动启动（cwd=仓库根）
// 会得到两个不同的数据库文件。
// 测试环境用 ":memory:" 或显式 DB_PATH，不受此默认值影响。
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(packageRoot, "..", "..");
// DB_PATH 支持绝对路径与相对路径：相对路径（如 .env 里的 data/tvbox-hub.db）
// 一律按仓库根解析，与 cwd 无关；":memory:" 等特殊值原样直通
const dbPathEnv = process.env.DB_PATH;
const dbPath =
  dbPathEnv === ":memory:"
    ? dbPathEnv
    : resolve(repoRoot, dbPathEnv ?? join("data", "tvbox-hub.db"));
const appDb = createDb(dbPath);
migrateDb(appDb);

// 管理员凭据播种值：来自环境变量，仅在数据库首次播种时使用一次。
// 两者都没配时用默认 admin/admin123，之后由设置页维护（真相源在数据库）。
const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
  console.warn(
    "[auth] 未配置 ADMIN_USERNAME / ADMIN_PASSWORD，首次启动将使用默认 admin/admin123，请登录后到设置页修改",
  );
}

// 显式重置开关：只有 RESET_ADMIN=1 且账密齐全时才覆盖库中凭据
const RESET_ADMIN = process.env.RESET_ADMIN === "1";
if (RESET_ADMIN && (!ADMIN_USERNAME || !ADMIN_PASSWORD)) {
  console.warn("[auth] RESET_ADMIN=1 但未配置 ADMIN_USERNAME / ADMIN_PASSWORD，重置已跳过");
}

// 会话签名密钥：未配置时每次启动随机生成（重启后旧会话全部失效），
// 配置后可跨重启保持会话
const SESSION_SECRET = process.env.SESSION_SECRET ?? randomBytes(32).toString("hex");
if (!process.env.SESSION_SECRET) {
  console.warn("[auth] 未配置 SESSION_SECRET，服务重启后所有会话将失效");
}

const SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS ?? 168);

// 后台构建产物：单镜像部署时由服务端托管（ADMIN_DIST 可覆盖；
// 相对路径按仓库根解析）。本地开发通常由 Vite 提供，目录不存在时自动跳过。
const staticDir = resolve(repoRoot, process.env.ADMIN_DIST ?? join("apps", "admin", "dist"));

const app = createApp({
  db: appDb,
  auth: {
    username: ADMIN_USERNAME,
    password: ADMIN_PASSWORD,
    secret: SESSION_SECRET,
    ttlHours: SESSION_TTL_HOURS,
  },
  staticDir,
  resetAdmin: RESET_ADMIN,
});

// 站点定时检测：只探 host 连通性。默认 6 小时，可用 HEALTH_CHECK_INTERVAL_HOURS 调整。
const CHECK_INTERVAL_HOURS = Number(process.env.HEALTH_CHECK_INTERVAL_HOURS ?? 6);
if (Number.isFinite(CHECK_INTERVAL_HOURS) && CHECK_INTERVAL_HOURS > 0) {
  const timer = setInterval(
    () => {
      void checkAllResourceSites(appDb).catch((err) => {
        console.error("[health] 定时检测失败", err);
      });
    },
    CHECK_INTERVAL_HOURS * 60 * 60 * 1000,
  );
  timer.unref();
  console.log(`站点定时检测间隔: ${CHECK_INTERVAL_HOURS} 小时`);
}

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`TVBox Hub 服务端已启动: http://localhost:${info.port}`);
  console.log(`数据库: ${dbPath}`);
});
