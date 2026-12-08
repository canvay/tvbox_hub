import type { SiteType } from "@tvbox-hub/shared";

export interface HealthCheckResult {
  ok: boolean;
  /** 请求耗时（毫秒） */
  latencyMs: number;
  /** 失败/跳过原因 */
  reason?: string;
}

const TIMEOUT_MS = 8000;

/** 与 URL 类型无关的判定：把 ac=list 参数补齐（已有 ac 参数则原样使用） */
function withAcList(url: string): string {
  if (/[?&]ac=/i.test(url)) return url;
  return url + (url.includes("?") ? "&" : "?") + "ac=list";
}

/**
 * 按站点类型探测上游可用性：
 * - type 0 (XML)：2xx 且响应含 XML 标签
 * - type 1 (CMS JSON)：2xx 且 JSON 符合 maccms 结构（code=1 / list / class 数组）
 * - type 3 (爬虫)：api 可能是 csp_ 类名等非 URL，无法探测 → 跳过
 * - type 4 (JSON 扩展)：2xx 且响应可解析为 JSON
 * 超时 8 秒；失败只返回结果，不抛异常。
 */
export async function performCheck(
  type: SiteType,
  url: string,
  fetchFn: typeof fetch = fetch,
): Promise<HealthCheckResult> {
  const startedAt = Date.now();

  if (type === 3) {
    return { ok: false, latencyMs: 0, reason: "爬虫源接口无法直接探测，暂不支持测活" };
  }

  const target = type === 0 || type === 1 ? withAcList(url) : url;
  try {
    const res = await fetchFn(target, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "Mozilla/5.0 (TVBox Hub health check)" },
    });
    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      return { ok: false, latencyMs, reason: `HTTP ${res.status}` };
    }

    if (type === 0) {
      const text = await res.text();
      const looksLikeXml = /^\s*(<\?xml|<rss|<video)/i.test(text);
      return looksLikeXml
        ? { ok: true, latencyMs }
        : { ok: false, latencyMs, reason: "响应不是 XML 采集格式" };
    }

    // type 1 与 4 都按 JSON 校验，type 1 额外要求 maccms 结构
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, latencyMs, reason: "响应不是合法 JSON" };
    }
    if (type === 1) {
      const j = json as { code?: unknown; list?: unknown; class?: unknown };
      const looksLikeMaccms = j.code === 1 || Array.isArray(j.list) || Array.isArray(j.class);
      return looksLikeMaccms
        ? { ok: true, latencyMs }
        : { ok: false, latencyMs, reason: "JSON 结构不符合 maccms" };
    }
    return { ok: true, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const name = (err as { name?: string }).name;
    return {
      ok: false,
      latencyMs,
      reason: name === "TimeoutError" || name === "AbortError" ? `超时(${TIMEOUT_MS / 1000}s)` : String((err as Error).message ?? err).slice(0, 100),
    };
  }
}
