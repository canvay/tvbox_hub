// 单条旅程运行包装：注入本次运行专用的临时库与会话路径。
// playwright.config.ts 在主进程与 worker 进程会分别求值，不能靠 process.pid 生成默认路径，
// 否则 globalSetup 写出的会话文件与 worker 期望的路径不一致。
import { spawn } from "node:child_process";
import { unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const playwrightCli = require.resolve("@playwright/test/cli");
const e2eDir = join(dirname(fileURLToPath(import.meta.url)), "..");

const runId = `one-${process.pid}-${Date.now()}`;
const dbPath = join(tmpdir(), `tvbox-hub-e2e-${runId}.db`);
const statePath = join(tmpdir(), `tvbox-hub-e2e-state-${runId}.json`);

const child = spawn(process.execPath, [playwrightCli, "test", ...process.argv.slice(2)], {
  cwd: e2eDir,
  env: {
    ...process.env,
    E2E_RUN_ID: runId,
    // 与全量分片端口错开，减少撞端口；仍可用环境变量覆盖
    E2E_API_PORT: process.env.E2E_API_PORT ?? "3299",
    E2E_UI_PORT: process.env.E2E_UI_PORT ?? "5299",
    E2E_DB_PATH: dbPath,
    E2E_STORAGE_STATE: statePath,
    // 单独产物目录，避免清理时影响全量分片的 test-results
    E2E_OUTPUT_DIR: join(e2eDir, "test-results", "single"),
  },
  stdio: "inherit",
});

child.on("exit", async (code, signal) => {
  await Promise.all(
    [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, statePath].map((file) =>
      unlink(file).catch(() => {}),
    ),
  );
  process.exitCode = code ?? (signal ? 1 : 0);
});
