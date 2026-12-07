import { readdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * 清理本目录所有 E2E 临时库（含历史运行残留）：
 * 命名带运行 pid，异常中断（如 webServer 超时）可能跳过 teardown，
 * 因此按前缀兜底清扫，而不是只删本进程的那份。
 */
export default async function globalTeardown() {
  const dir = tmpdir();
  const files = await readdir(dir).catch(() => [] as string[]);
  const stale = files.filter((f) => /^tvbox-hub-e2e-.*\.db(-wal|-shm)?$/.test(f));
  await Promise.all(
    stale.map((f) => unlink(join(dir, f)).catch(() => {})),
  );
}
