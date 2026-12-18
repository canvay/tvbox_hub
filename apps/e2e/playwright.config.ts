import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * 测试专用端口：与开发环境（3100/5173）错开，避免日常开发服务占用导致冲突。
 * 多分片运行时由 run-e2e.mjs 注入 E2E_API_PORT / E2E_UI_PORT / E2E_DB_PATH，
 * 每个分片一套独立端口与 SQLite 文件，因此可并行且互不污染。
 */
const API_PORT = Number(process.env.E2E_API_PORT ?? 3199);
const UI_PORT = Number(process.env.E2E_UI_PORT ?? 5199);
const STUB_PORT = 3198;
const RUN_ID = process.env.E2E_RUN_ID ?? String(process.pid);
const dbFile = process.env.E2E_DB_PATH ?? join(tmpdir(), `tvbox-hub-e2e-${RUN_ID}.db`);
const stateFile =
  process.env.E2E_STORAGE_STATE ?? join(tmpdir(), `tvbox-hub-e2e-state-${RUN_ID}.json`);

export const E2E_ADMIN = {
  username: "admin",
  password: "e2e-pass-123",
};

export const E2E_STORAGE_STATE = stateFile;

export default defineConfig({
  testDir: "./tests",
  // 每个分片独立的产物目录，避免并行时互相清理掉对方的 trace
  outputDir: process.env.E2E_OUTPUT_DIR ?? "./test-results",
  timeout: 30_000,
  // 每个分片进程内部串行；并行由 run-e2e.mjs 的多个分片提供（各自独立 DB）。
  workers: 1,
  use: {
    baseURL: `http://localhost:${UI_PORT}`,
    // global-setup 用 API 预登录一次写出的会话；避免每个用例重走 UI 登录。
    storageState: stateFile,
    // 失败时保留 trace，HTML 报告里可回放定位
    trace: "retain-on-failure",
  },
  reporter:
    process.env.E2E_BLOB_REPORT === "1"
      ? [["blob"]]
      : [["list"], ["html", { open: "never" }]],
  globalSetup: "./global-setup.ts",
  globalTeardown: "./teardown.ts",
  webServer: [
    // maccms 形状的模拟上游（检测旅程的"可达上游"）。由 run-e2e.mjs 统一拉起，
    // 分片之间共享（只读），所以复用而不重复启动。
    {
      command: "node stub-upstream.mjs",
      url: `http://localhost:${STUB_PORT}/`,
      reuseExistingServer: true,
    },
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
        // vite 监听本分片端口，并把 /api 代理到本分片的服务端
        VITE_PORT: String(UI_PORT),
        VITE_API_TARGET: `http://localhost:${API_PORT}`,
      },
    },
  ],
});
