// E2E 并行运行器：拉起一个共享 stub，再按 --shard 启动 N 个 Playwright 进程。
// 每个分片进程有自己的端口、SQLite 库与会话文件（由 playwright.config.ts 从 env 读取），
// 因此分片之间真正隔离，可同时跑；进程内部仍串行，避免同库内的状态互相干扰。
import { spawn } from "node:child_process";
import { readdir, rm, unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const playwrightCli = require.resolve("@playwright/test/cli");
const here = dirname(fileURLToPath(import.meta.url));
const e2eDir = join(here, "..");
const stubPort = 3198;
const shards = Math.max(1, Number(process.env.E2E_SHARDS ?? 4));
const runId = `${process.pid}-${Date.now()}`;
const blobDir = join(e2eDir, "blob-report");

function child(args, env) {
  return spawn(process.execPath, [playwrightCli, ...args], {
    cwd: e2eDir,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
}

function waitForExit(proc) {
  return new Promise((resolve) => proc.on("exit", (code) => resolve(code ?? 1)));
}

async function waitUntilReady(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`stub 未能在 ${timeoutMs}ms 内就绪：${url}`);
}

async function cleanTemp() {
  const dir = tmpdir();
  const files = await readdir(dir).catch(() => []);
  const stale = files.filter((f) => /^tvbox-hub-e2e-.*\.(db(-wal|-shm)?|json)$/.test(f));
  await Promise.all(stale.map((f) => unlink(join(dir, f)).catch(() => {})));
}

async function main() {
  await cleanTemp();
  await rm(blobDir, { recursive: true, force: true });

  const stub = spawn(process.execPath, [join(e2eDir, "stub-upstream.mjs")], {
    cwd: e2eDir,
    stdio: "inherit",
  });
  let failed = false;
  try {
    await waitUntilReady(`http://localhost:${stubPort}/`);

    const workers = [];
    for (let i = 0; i < shards; i++) {
      const apiPort = 3199 + i;
      const uiPort = 5199 + i;
      workers.push(
        child(
          ["test", `--shard=${i + 1}/${shards}`, "--reporter=blob"],
          {
            E2E_RUN_ID: runId,
            E2E_API_PORT: String(apiPort),
            E2E_UI_PORT: String(uiPort),
            E2E_DB_PATH: join(tmpdir(), `tvbox-hub-e2e-${runId}-${i}.db`),
            E2E_STORAGE_STATE: join(tmpdir(), `tvbox-hub-e2e-state-${runId}-${i}.json`),
            E2E_OUTPUT_DIR: join(e2eDir, "test-results", `shard-${i + 1}`),
            E2E_BLOB_REPORT: "1",
            // 多个分片写同一个 blob-report 目录，禁止各进程重跑时清空别人的产物
            PWTEST_BLOB_DO_NOT_REMOVE: "1",
          },
        ),
      );
    }
    const codes = await Promise.all(workers.map(waitForExit));
    failed = codes.some((c) => c !== 0);

    const blobs = await readdir(blobDir).catch(() => []);
    if (blobs.some((f) => f.endsWith(".zip"))) {
      const merged = child(["merge-reports", blobDir, "--reporter=list,html"], {});
      failed = (await waitForExit(merged)) !== 0 || failed;
    } else {
      console.error("没有生成任何 blob 报告，跳过合并");
      failed = true;
    }
  } finally {
    stub.kill();
  }
  process.exitCode = failed ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
