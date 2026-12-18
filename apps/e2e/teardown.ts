import { unlink } from "node:fs/promises";

/**
 * 只清理本分片的临时库与会话文件。分片并行时不能按前缀全局清扫，
 * 否则先结束的分片会删掉别的分片还在用的库文件。
 * 历史残留由 run-e2e.mjs 在整轮开始前统一清扫。
 */
export default async function globalTeardown() {
  const files = [process.env.E2E_DB_PATH, process.env.E2E_STORAGE_STATE].filter(
    (f): f is string => Boolean(f),
  );
  await Promise.all(files.map((f) => unlink(f).catch(() => {})));
}
