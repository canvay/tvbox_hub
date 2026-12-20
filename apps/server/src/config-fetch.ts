/**
 * 远程文本抓取（票 19 从 sites.ts 抽出共用）：
 * 超时；GitHub raw 直连失败自动回退镜像。
 * 配置导入、外部数据源检测与 js 爬虫规则抓取共用同一套镜像/超时策略。
 */

const IMPORT_TIMEOUT_MS = 10_000;
/**
 * GitHub raw 直连在部分网络下被阻断，社区惯例是加镜像前缀抓取。
 * 仅对 raw.githubusercontent.com 的地址回退，镜像列表按需增删。
 */
const GH_RAW_HOST = "raw.githubusercontent.com";
const GH_MIRRORS = ["https://gh-proxy.org/", "https://ghfast.top/"];

export interface FetchResult {
  text: string;
  /** 实际使用的来源标签（"直连" 或镜像名），用于前端提示 */
  via: string;
}

/**
 * 通用远程文本抓取：可配置超时、UA 与最大读取长度（规则脚本限制大小）。
 * 所有来源都失败时抛错，错误信息含每个来源的原因。
 */
export async function fetchRemoteText(
  url: string,
  fetchFn: typeof fetch,
  options: { timeoutMs?: number; userAgent?: string; maxBytes?: number } = {},
): Promise<FetchResult> {
  const timeoutMs = options.timeoutMs ?? IMPORT_TIMEOUT_MS;
  const userAgent = options.userAgent ?? "Mozilla/5.0 (TVBox Hub import)";
  const attempts: Array<{ label: string; url: string }> = [{ label: "直连", url }];
  // 已带镜像前缀的地址不再叠加镜像
  if (url.includes(GH_RAW_HOST) && !GH_MIRRORS.some((m) => url.startsWith(m))) {
    for (const mirror of GH_MIRRORS) {
      attempts.push({ label: `镜像 ${new URL(mirror).host}`, url: mirror + url });
    }
  }
  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const res = await fetchFn(attempt.url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "User-Agent": userAgent },
      });
      if (!res.ok) {
        errors.push(`${attempt.label}: HTTP ${res.status}`);
        continue;
      }
      let text = await res.text();
      if (options.maxBytes && text.length > options.maxBytes)
        text = text.slice(0, options.maxBytes);
      return { text, via: attempt.label };
    } catch (err) {
      const name = (err as { name?: string }).name;
      const reason =
        name === "TimeoutError" || name === "AbortError"
          ? `超时（${timeoutMs / 1000}s）`
          : String((err as Error).message ?? err).slice(0, 60);
      errors.push(`${attempt.label}: ${reason}`);
    }
  }
  throw new Error(`所有来源均失败 → ${errors.join("；")}`);
}

/** 配置原文抓取（保持原有 10s 超时与 UA） */
export async function fetchConfigText(url: string, fetchFn: typeof fetch): Promise<FetchResult> {
  return fetchRemoteText(url, fetchFn);
}
