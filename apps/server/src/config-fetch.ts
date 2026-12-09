/**
 * TVBox 配置地址抓取（票 19 从 sites.ts 抽出共用）：
 * 10s 超时；GitHub raw 直连失败自动回退镜像。
 * 导入预览与外部源地址级测活共用。
 */

const IMPORT_TIMEOUT_MS = 10_000;
/**
 * GitHub raw 直连在部分网络下被阻断，社区惯例是加镜像前缀抓取。
 * 仅对 raw.githubusercontent.com 的地址回退，镜像列表按需增删。
 */
const GH_RAW_HOST = "raw.githubusercontent.com";
const GH_MIRRORS = ["https://gh-proxy.org/"];

export interface FetchResult {
  text: string;
  /** 实际使用的来源标签（"直连" 或镜像名），用于前端提示 */
  via: string;
}

export async function fetchConfigText(url: string, fetchFn: typeof fetch): Promise<FetchResult> {
  const attempts: Array<{ label: string; url: string }> = [
    { label: "直连", url },
  ];
  if (url.includes(GH_RAW_HOST)) {
    for (const mirror of GH_MIRRORS) {
      attempts.push({ label: `镜像 ${new URL(mirror).host}`, url: mirror + url });
    }
  }
  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const res = await fetchFn(attempt.url, {
        signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
        headers: { "User-Agent": "Mozilla/5.0 (TVBox Hub import)" },
      });
      if (!res.ok) {
        errors.push(`${attempt.label}: HTTP ${res.status}`);
        continue;
      }
      return { text: await res.text(), via: attempt.label };
    } catch (err) {
      const name = (err as { name?: string }).name;
      const reason =
        name === "TimeoutError" || name === "AbortError"
          ? `超时（${IMPORT_TIMEOUT_MS / 1000}s）`
          : String((err as Error).message ?? err).slice(0, 60);
      errors.push(`${attempt.label}: ${reason}`);
    }
  }
  throw new Error(`所有来源均失败 → ${errors.join("；")}`);
}
