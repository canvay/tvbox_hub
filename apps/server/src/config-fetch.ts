import { TVBOX_UA, UA_FALLBACKS } from "./user-agent.js";

/**
 * 远程文本抓取（票 19 从 sites.ts 抽出共用）：
 * 超时；GitHub raw 直连失败自动回退镜像；命中 UA 导流页时换候选 UA 重试。
 * 配置导入、外部数据源检测与 js 爬虫规则抓取共用同一套镜像/超时策略。
 */

const IMPORT_TIMEOUT_MS = 10_000;
/**
 * GitHub raw 直连在部分网络下被阻断，社区惯例是加镜像前缀抓取。
 * 仅对 raw.githubusercontent.com 的地址回退，镜像列表按需增删。
 */
const GH_RAW_HOST = "raw.githubusercontent.com";
const GH_MIRRORS = ["https://gh-proxy.org/", "https://ghfast.top/"];

/** HTML 导航页不是配置/规则文本；只看开头，避免误伤含 HTML 片段的内容 */
function isHtmlLandingPage(text: string): boolean {
  return /^\s*(?:<!doctype\s+html\b|<html\b)/i.test(text.slice(0, 512));
}

export interface FetchResult {
  text: string;
  /** 实际使用的来源标签（"直连" 或镜像名，可带 UA 回退标注），用于前端提示 */
  via: string;
}

/**
 * 通用远程文本抓取：可配置超时、UA 与最大读取长度（规则脚本限制大小）。
 * 所有来源都失败时抛错，错误信息含每个来源的原因。
 */
export async function fetchRemoteText(
  url: string,
  fetchFn: typeof fetch,
  options: {
    timeoutMs?: number;
    userAgent?: string;
    maxBytes?: number;
    /** 命中 HTML 导流页时换候选 UA 重试（配置源抓取开启） */
    uaFallback?: boolean;
  } = {},
): Promise<FetchResult> {
  const timeoutMs = options.timeoutMs ?? IMPORT_TIMEOUT_MS;
  const userAgent = options.userAgent ?? TVBOX_UA;
  const attempts: Array<{ label: string; url: string }> = [{ label: "直连", url }];
  // 已带镜像前缀的地址不再叠加镜像
  if (url.includes(GH_RAW_HOST) && !GH_MIRRORS.some((m) => url.startsWith(m))) {
    for (const mirror of GH_MIRRORS) {
      attempts.push({ label: `镜像 ${new URL(mirror).host}`, url: mirror + url });
    }
  }
  const uaAttempts = [{ ua: userAgent, tag: "" }, ...(options.uaFallback ? UA_FALLBACKS : [])];
  const errors: string[] = [];
  for (const attempt of attempts) {
    // 只有导流页才换 UA：网络错误/HTTP 错误不重复请求，错误信息也不会膨胀
    for (const uaAttempt of uaAttempts) {
      const label = uaAttempt.tag ? `${attempt.label} · ${uaAttempt.tag}` : attempt.label;
      try {
        const res = await fetchFn(attempt.url, {
          signal: AbortSignal.timeout(timeoutMs),
          headers: { "User-Agent": uaAttempt.ua },
        });
        if (!res.ok) {
          errors.push(`${label}: HTTP ${res.status}`);
          break;
        }
        let text = await res.text();
        if (options.maxBytes && text.length > options.maxBytes)
          text = text.slice(0, options.maxBytes);
        if (isHtmlLandingPage(text)) {
          errors.push(`${label}: 响应是 HTML 页面（疑似按 UA 导流）`);
          continue;
        }
        return { text, via: label };
      } catch (err) {
        const name = (err as { name?: string }).name;
        const reason =
          name === "TimeoutError" || name === "AbortError"
            ? `超时（${timeoutMs / 1000}s）`
            : String((err as Error).message ?? err).slice(0, 60);
        errors.push(`${label}: ${reason}`);
        break;
      }
    }
  }
  throw new Error(`所有来源均失败 → ${errors.join("；")}`);
}

/** 配置原文抓取（保持原有 10s 超时与 UA，额外按 UA 分流做回退） */
export async function fetchConfigText(url: string, fetchFn: typeof fetch): Promise<FetchResult> {
  return fetchRemoteText(url, fetchFn, { uaFallback: true });
}
