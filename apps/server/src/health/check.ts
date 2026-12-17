import {
  extractHost,
  inferSpiderType,
  type SiteType,
  type TargetHostResult,
} from "@tvbox-hub/shared";
import { extractTargetHostsFromScript, loadRuleText } from "../spider-host.js";

export interface HealthCheckResult {
  ok: boolean;
  /** 请求耗时（毫秒） */
  latencyMs: number;
  /** 失败/跳过原因 */
  reason?: string;
  /** js 爬虫源检测时解析出的资源站地址（供调用方落库） */
  host?: string | null;
  /** 检测时从上游页面抓取到的站点名称（供调用方更新站点） */
  siteName?: string | null;
  /** 检测时从上游页面抓取到的站点图标绝对地址（供调用方落库） */
  iconUrl?: string | null;
  /** 目标资源站候选及其可达性（仅接口级探测返回；真实站点检测为空） */
  targetHosts?: TargetHostResult[];
}

/** 从上游页面文本提取站点名称：优先 HTML <title>，其次 JSON 的 name/sitename/title 字段 */
export function extractSiteNameFromText(text: string, maxLen = 100): string | null {
  const clean = (value: string): string | null => {
    // 保留标题全文（含 "-" 及之后内容），仅去掉空白符
    const trimmed = value
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/\s+/g, "")
      .trim();
    return trimmed && trimmed.length <= maxLen ? trimmed : null;
  };
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
  if (title?.[1]) {
    const name = clean(title[1]);
    if (name) return name;
  }
  try {
    const obj = JSON.parse(text) as Record<string, unknown> | null;
    if (obj && typeof obj === "object") {
      for (const key of ["name", "sitename", "siteName", "title"]) {
        const value = obj[key];
        if (typeof value === "string") {
          const name = clean(value);
          if (name) return name;
        }
      }
    }
  } catch {
    /* 非 JSON 文本忽略 */
  }
  return null;
}

/**
 * 从上游页面文本抓取站点图标地址：优先 <link rel="icon|shortcut icon">，
 * 其次页面内 <img> 之外的默认 /favicon.ico；统一解析为绝对 http(s) URL。
 */
export function extractSiteIconFromText(text: string, baseUrl: string): string | null {
  const candidates: string[] = [];
  const linkPattern = /<link\b[^>]*>/gi;
  for (const tag of text.match(linkPattern) ?? []) {
    if (!/\brel\s*=\s*["']?[^"'>]*icon/i.test(tag)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (href) candidates.push(href);
  }
  candidates.push("/favicon.ico");
  for (const candidate of candidates) {
    try {
      const resolved = new URL(candidate, baseUrl);
      if (resolved.protocol === "http:" || resolved.protocol === "https:") {
        return resolved.toString();
      }
    } catch {
      /* 非法 URL 忽略，尝试下一个候选 */
    }
  }
  return null;
}

/** 裸 host 补成可请求 URL（与检测同语义） */
function siteBaseUrl(normalized: string): string {
  return /:\d+$/.test(normalized) ? `http://${normalized}` : hostUrl(normalized);
}

const TIMEOUT_MS = 8000;
const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 13; SM-S908B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

/** 与 URL 类型无关的判定：把 ac=list 参数补齐（已有 ac 参数则原样使用） */
function withAcList(url: string): string {
  if (/[?&]ac=/i.test(url)) return url;
  return url + (url.includes("?") ? "&" : "?") + "ac=list";
}

/** 入参 host：接受裸域名[:端口]或完整 URL，非法值返回 null */
function normalizeHost(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return extractHost(raw);
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(raw) ? raw : null;
}

/** 把裸 host 补成可请求的 URL */
function hostUrl(host: string): string {
  return /^https?:\/\//i.test(host) ? host : `https://${host}`;
}

/**
 * 按站点类型探测上游可用性：
 * - type 0 (XML)：2xx 且响应含 XML 标签
 * - type 1 (CMS JSON)：2xx 且 JSON 符合 maccms 结构
 * - type 3 (js / python 脚本爬虫)：抓规则脚本取资源站 host，再探测资源站是否可达
 *   （仅要求 host 可访问，不校验响应状态码与响应内容）；jar / 其他爬虫跳过
 * - type 4 (JSON 扩展)：2xx 且响应可解析为 JSON
 * 超时 8 秒；失败只返回结果，不抛异常。
 */
/**
 * 真实站点检测：只判断 host 连通性，不看状态码与响应内容。
 * 与接口接入类型无关，站点没有接口 url 时也可用 host 检测。
 */
export async function checkHostConnectivity(
  host: string | null | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<HealthCheckResult> {
  const startedAt = Date.now();
  const normalized = normalizeHost(host);
  if (!normalized) {
    return { ok: false, latencyMs: 0, reason: "站点未配置有效 host" };
  }
  try {
    // 带显式端口的本地/自建服务多为 http；裸域名按 https 探测
    const target = siteBaseUrl(normalized);
    const response = await fetchFn(target, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": MOBILE_UA },
      redirect: "follow",
    });
    // 检测连通性的同时抓一页文本提取站点名称与图标；读取失败不影响连通性判定
    let siteName: string | null = null;
    let iconUrl: string | null = null;
    try {
      const text = await response.text();
      siteName = extractSiteNameFromText(text);
      iconUrl = extractSiteIconFromText(text, target);
    } catch {
      /* 响应体不可读时忽略名称与图标 */
    }
    return { ok: true, latencyMs: Date.now() - startedAt, siteName, iconUrl };
  } catch (err) {
    const name = (err as { name?: string }).name;
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      reason:
        name === "TimeoutError" || name === "AbortError"
          ? `站点超时(${TIMEOUT_MS / 1000}s)`
          : String((err as Error).message ?? err).slice(0, 100),
    };
  }
}

/**
 * 接口级探测：按接入类型判断接口有效性，并给出目标资源站候选。
 * type 0/1/4 校验响应格式，targetHosts 取接口 host；
 * type 3 抓脚本解析出全部疑似目标站并逐项探测，任一可达即有效；
 * java/http/unknown 无法直接探测。
 */
export async function performCheck(
  type: SiteType,
  url: string,
  fetchFn: typeof fetch = fetch,
  ctx: { spiderType?: string | null; host?: string | null } = {},
): Promise<HealthCheckResult> {
  const startedAt = Date.now();
  const elapsed = () => Date.now() - startedAt;

  if (type === 3) {
    const spiderType = ctx.spiderType ?? inferSpiderType(url);
    if (spiderType !== "js" && spiderType !== "python") {
      return {
        ok: false,
        latencyMs: 0,
        reason: "爬虫源接口无法直接探测，暂不支持该类型检测",
        host: null,
        targetHosts: [],
      };
    }

    // 抓脚本解析全部疑似目标站（loadRuleText 带缓存，重复检测不会重复下载）
    let candidates: string[];
    try {
      const { text } = await loadRuleText(url, fetchFn, spiderType);
      candidates = extractTargetHostsFromScript(text, url, spiderType);
    } catch (err) {
      return {
        ok: false,
        latencyMs: elapsed(),
        reason: `规则脚本抓取失败：${String((err as Error).message ?? err).slice(0, 80)}`,
        host: null,
        targetHosts: [],
      };
    }

    // 已知首选 host 提到最前，仍保留脚本解析出的全部候选
    const preferred = normalizeHost(ctx.host);
    if (preferred) {
      const key = preferred.toLowerCase();
      candidates = [preferred, ...candidates.filter((h) => h.toLowerCase() !== key)];
    }
    if (candidates.length === 0) {
      return {
        ok: false,
        latencyMs: elapsed(),
        reason: "未能从规则脚本解析出资源站地址",
        host: null,
        targetHosts: [],
      };
    }

    // 逐项探测：fetch 未抛错即可达，不要求 2xx、不校验响应内容
    const probed: Array<TargetHostResult & { reason?: string }> = await Promise.all(
      candidates.map(async (host) => {
        const t0 = Date.now();
        try {
          await fetchFn(hostUrl(host), {
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: { "User-Agent": MOBILE_UA },
            redirect: "follow",
          });
          return { host, ok: true, latencyMs: Date.now() - t0 };
        } catch (err) {
          const name = (err as { name?: string }).name;
          return {
            host,
            ok: false,
            latencyMs: Date.now() - t0,
            reason:
              name === "TimeoutError" || name === "AbortError"
                ? `资源站超时(${TIMEOUT_MS / 1000}s)`
                : String((err as Error).message ?? err).slice(0, 100),
          };
        }
      }),
    );

    const targetHosts: TargetHostResult[] = probed.map(({ host, ok, latencyMs }) => ({
      host,
      ok,
      latencyMs,
    }));
    const firstOk = probed.find((t) => t.ok);
    return {
      ok: Boolean(firstOk),
      latencyMs: elapsed(),
      reason: firstOk ? undefined : (probed.find((t) => !t.ok)?.reason ?? "目标资源站均不可达"),
      host: firstOk?.host ?? candidates[0] ?? null,
      targetHosts,
    };
  }

  const targetHost = extractHost(url);
  const withTargets = (result: HealthCheckResult): HealthCheckResult => ({
    ...result,
    targetHosts: targetHost
      ? [{ host: targetHost, ok: result.ok, latencyMs: result.latencyMs }]
      : [],
  });

  const target = type === 0 || type === 1 ? withAcList(url) : url;
  try {
    const res = await fetchFn(target, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "Mozilla/5.0 (TVBox Hub health check)" },
    });
    const latencyMs = elapsed();

    if (!res.ok) {
      return withTargets({ ok: false, latencyMs, reason: `HTTP ${res.status}` });
    }

    if (type === 0) {
      const text = await res.text();
      const looksLikeXml = /^\s*(<\?xml|<rss|<video)/i.test(text);
      return withTargets(
        looksLikeXml
          ? { ok: true, latencyMs }
          : { ok: false, latencyMs, reason: "响应不是 XML 采集格式" },
      );
    }

    // type 1 与 4 都按 JSON 校验，type 1 额外要求 maccms 结构
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return withTargets({ ok: false, latencyMs, reason: "响应不是合法 JSON" });
    }
    if (type === 1) {
      const j = json as { code?: unknown; list?: unknown; class?: unknown };
      const looksLikeMaccms = j.code === 1 || Array.isArray(j.list) || Array.isArray(j.class);
      return withTargets(
        looksLikeMaccms
          ? { ok: true, latencyMs }
          : { ok: false, latencyMs, reason: "JSON 结构不符合 maccms" },
      );
    }
    return withTargets({ ok: true, latencyMs });
  } catch (err) {
    const latencyMs = elapsed();
    const name = (err as { name?: string }).name;
    return withTargets({
      ok: false,
      latencyMs,
      reason:
        name === "TimeoutError" || name === "AbortError"
          ? `超时(${TIMEOUT_MS / 1000}s)`
          : String((err as Error).message ?? err).slice(0, 100),
    });
  }
}
