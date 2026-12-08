import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * 测试专用端口：与开发环境（3100/5173）错开，避免日常开发服务占用导致冲突。
 * webServer 拉起真实双服务（vite + Hono），服务端用临时 SQLite 文件 + 测试夹具凭据，
 * 测试结束由 teardown.ts 清理。
 */
const API_PORT = 3199;
const UI_PORT = 5199;
const dbFile = join(tmpdir(), `tvbox-hub-e2e-${process.pid}.db`);

export const E2E_ADMIN = {
  username: "admin",
  password: "e2e-pass-123",
};

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  // 单 worker 顺序执行：部分旅程会变更全局状态（如版本回滚翻转全部站点启停），
  // 并行会互相干扰；串行牺牲一点时长换取确定性
  workers: 1,
  fullyParallel: true,
  use: {
    baseURL: `http://localhost:${UI_PORT}`,
    // 失败时保留 trace，HTML 报告里可回放定位
    trace: "retain-on-failure",
  },
  reporter: [["list"], ["html", { open: "never" }]],
  globalTeardown: "./teardown.ts",
  webServer: [
    {
      command: "pnpm --filter @tvbox-hub/server run dev:e2e",
      url: `http://localhost:${API_PORT}/api/ping`,
      reuseExistingServer: false,
      env: {
        PORT: String(API_PORT),
        DB_PATH: dbFile,
        // 测试夹具凭据：仅存在于本临时库，与真实凭据（环境变量）无关
        ADMIN_USERNAME: E2E_ADMIN.username,
        ADMIN_PASSWORD: E2E_ADMIN.password,
        SESSION_SECRET: "e2e-secret",
      },
    },
    {
      command: "pnpm --filter @tvbox-hub/admin run dev:e2e",
      url: `http://localhost:${UI_PORT}`,
      reuseExistingServer: false,
      env: {
        // vite 代理指向测试端口的服务端
        VITE_API_TARGET: `http://localhost:${API_PORT}`,
      },
    },
    // maccms 形状的模拟上游（测活旅程的"可达上游"）
    {
      command: "node stub-upstream.mjs",
      url: "http://localhost:3198/",
      reuseExistingServer: false,
    },
  ],
});
