// 视觉基线单跑器：为 Playwright 主进程与 worker 注入同一组临时 DB / storageState 路径。
// playwright.config.ts 默认用 process.pid 生成路径，多个 worker 会看到不同 pid；
// run-e2e.mjs 已通过 E2E_RUN_ID 等环境变量解决，这里为 `pnpm test:visual` 提供同等隔离。
import { spawn } from "node:child_process";
import { unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const playwrightCli = require.resolve("@playwright/test/cli");
const here = dirname(fileURLToPath(import.meta.url));
const e2eDir = join(here, "..");
const runId = `${process.pid}-${Date.now()}`;
const dbPath = join(tmpdir(), `tvbox-hub-e2e-${runId}.db`);
const statePath = join(tmpdir(), `tvbox-hub-e2e-state-${runId}.json`);

const proc = spawn(
  process.execPath,
  [playwrightCli, "test", "visual-baseline", ...process.argv.slice(2)],
  {
    cwd: e2eDir,
    env: {
      ...process.env,
      E2E_RUN_ID: runId,
      E2E_DB_PATH: dbPath,
      E2E_STORAGE_STATE: statePath,
    },
    stdio: "inherit",
  },
);

const code = await new Promise((resolve) => proc.on("exit", (c) => resolve(c ?? 1)));
await Promise.all(
  [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, statePath].map((file) => unlink(file).catch(() => {})),
);
process.exitCode = code;
