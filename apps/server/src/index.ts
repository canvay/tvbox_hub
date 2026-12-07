import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { createDb } from "./db/index.js";

const port = Number(process.env.PORT ?? 3100);

// 数据库文件路径：默认写入仓库根的 data/ 目录（已 gitignore），
// 测试环境用 ":memory:"
const dbPath = process.env.DB_PATH ?? "data/tvbox-hub.db";
const { db } = createDb(dbPath);

const app = createApp();

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`TVBox Hub 服务端已启动: http://localhost:${info.port}`);
  console.log(`数据库: ${dbPath}`);
});
