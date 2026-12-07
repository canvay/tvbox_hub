import { defineConfig } from "drizzle-kit";

// drizzle-kit 迁移配置：表结构定义在 src/db/schema.ts，
// 迁移文件输出到 drizzle/ 目录（票 03 起实际使用）
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
