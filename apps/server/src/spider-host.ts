import type { ParsedSiteEntry } from "@tvbox-hub/shared";
import { extractHost } from "@tvbox-hub/shared";
import { fetchRemoteText } from "./config-fetch.js";

/** 单条脚本抓取超时与最大读取长度 */
const RULE_FETCH_TIMEOUT_MS = 12_000;
const RULE_MAX_BYTES = 500_000;
/** 预览一次最多抓多少条脚本，避免大配置拖慢请求 */
const MAX_SCRIPT_FETCHES = 20;
/** 规则内容本地缓存时长 */
const CACHE_TTL_MS = 10 * 60 * 1000;
/** 脚本里常见的代码托管/CDN 地址，不是资源站 */
const IGNORED_HOSTS = new Set([
  "github.com",
  "raw.githubusercontent.com",
  "gitee.com",
  "cdn.jsdelivr.net",
  "unpkg.com",
  "npmjs.com",
]);

/** 可抓脚本文本解析 host 的爬虫类型 */
export type ScriptKind = "js" | "python";

export interface RuleMeta {
  host: string | null;
  title: string | null;
  /** 规则风格：函数式 / 选择器 / js: 代码块 / 接口型 */
  style: string;
  isDrpy: boolean;
}

interface CachedRule extends RuleMeta {
  text: string;
  ts: number;
}

const ruleCache = new Map<string, CachedRule>();

/** 抓规则脚本文本；复用配置抓取的 GitHub raw 镜像兜底策略 */
export async function fetchRuleText(
  url: string,
  fetchFn: typeof fetch,
): Promise<{ text: string; via: string }> {
  return fetchRemoteText(url, fetchFn, {
    timeoutMs: RULE_FETCH_TIMEOUT_MS,
    userAgent: "Mozilla/5.0 (Linux; Android 13; TVBox Hub spider check)",
    maxBytes: RULE_MAX_BYTES,
  });
}

/**
 * 去掉 JS 的 // 行注释与 /* *\/ 块注释（字符串/模板串感知）。
 * 注释里的示例地址（如 http://localhost:8096）不能参与 host 解析。
 */
export function stripJsComments(code: string): string {
  let out = "";
  let i = 0;
  let quote: "'" | '"' | "`" | null = null;
  while (i < code.length) {
    const ch = code[i]!;
    if (quote) {
      out += ch;
      if (ch === "\\") {
        out += code[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === "/" && code[i + 1] === "/") {
      while (i < code.length && code[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      i += 2;
      while (i < code.length && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * 去掉 Python 的 # 行注释（字符串/三引号字符串感知）。
 * py 规则注释里的示例地址同样不能参与 host 解析。
 */
export function stripPythonComments(code: string): string {
  let out = "";
  let i = 0;
  let quote: "'" | '"' | null = null;
  let triple = false;
  while (i < code.length) {
    const ch = code[i]!;
    if (quote) {
      if (triple && code.slice(i, i + 3) === quote.repeat(3)) {
        out += code.slice(i, i + 3);
        i += 3;
        quote = null;
        triple = false;
        continue;
      }
      out += ch;
      if (ch === "\\") {
        out += code[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (!triple && ch === quote) quote = null;
      i++;
      continue;
    }
    if (code.slice(i, i + 3) === "'''" || code.slice(i, i + 3) === '"""') {
      quote = ch as "'" | '"';
      triple = true;
      out += code.slice(i, i + 3);
      i += 3;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === "#") {
      while (i < code.length && code[i] !== "\n") i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * 从脚本内容里找出资源站 host：
 * 优先取显式的 host 声明（JS: host: / let host =；Python: host = / base_url = 等），
 * 再退回统计 http(s) URL 的 host（排除脚本自身与代码托管）。
 * 扫描前剥离对应语言的注释，避免注释里的示例地址被误认成资源站。
 * 纯函数，不抛异常。
 */
export function extractHostFromScript(
  text: string,
  scriptUrl: string,
  kind: ScriptKind = "js",
): string | null {
  const clean = kind === "python" ? stripPythonComments(text) : stripJsComments(text);
  // JS 兼容 host:'...'、var/let/const host = '...' 与数组形式
  const jsDecl = /\b(?:var\s+|let\s+|const\s+)?host\s*[:=]\s*\[?\s*['"]([^'"\s$,]+)['"]/i;
  // Python 常见 host / HOST / base_url / site_url 等字面量赋值
  const pyDecl =
    /\b(?:host|HOST|base_url|BASE_URL|site_url|SITE_URL|api_url|API_URL)\s*=\s*['"]([^'"\s]+)['"]/;
  const explicit = clean.match(kind === "python" ? pyDecl : jsDecl);
  if (explicit) {
    const host = /^https?:\/\//i.test(explicit[1]!)
      ? extractHost(explicit[1])
      : /^[a-z0-9.-]+(:\d{1,5})?$/i.test(explicit[1]!)
        ? explicit[1]
        : null;
    if (host) return host;
  }

  const scriptHost = extractHost(scriptUrl);
  const counts = new Map<string, number>();
  for (const match of clean.match(/https?:\/\/[^\s'"`<>),;]+/gi) ?? []) {
    const host = extractHost(match);
    if (!host || host === scriptHost || IGNORED_HOSTS.has(host.toLowerCase())) continue;
    counts.set(host, (counts.get(host) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [host, count] of counts) {
    if (count > bestCount) {
      best = host;
      bestCount = count;
    }
  }
  return best;
}

/**
 * 从脚本内容提取全部疑似目标资源站 host：
 * 显式的 host 声明（JS: host: 'x' / let host = 'x' / host = ['a','b']；
 * Python: host = / base_url = 等）按出现顺序优先，其余按 http(s) URL 出现频次降序；
 * 排除脚本自身与代码托管/CDN；大小写不敏感去重，最多 limit 个。纯函数，不抛异常。
 */
export function extractTargetHostsFromScript(
  text: string,
  scriptUrl: string,
  kind: ScriptKind = "js",
  limit = 10,
): string[] {
  const clean = kind === "python" ? stripPythonComments(text) : stripJsComments(text);
  const scriptHost = extractHost(scriptUrl);
  const result: string[] = [];
  const seen = new Set<string>();

  /** 归一化显式声明值并加入结果（与 extractHostFromScript 的接受规则一致） */
  function addDeclared(raw: string): void {
    const value = raw.trim();
    const host = /^https?:\/\//i.test(value)
      ? extractHost(value)
      : /^[a-z0-9.-]+(:\d{1,5})?$/i.test(value)
        ? value
        : null;
    if (!host || host === scriptHost || IGNORED_HOSTS.has(host.toLowerCase())) return;
    const key = host.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(host);
  }

  // 1) 显式声明：先标量，再数组（host = ['a','b']）
  const scalarPattern =
    kind === "python"
      ? /\b(?:host|HOST|base_url|BASE_URL|site_url|SITE_URL|api_url|API_URL)\s*=\s*['"]([^'"\s]+)['"]/g
      : /\b(?:var\s+|let\s+|const\s+)?host\s*[:=]\s*['"]([^'"\s$,]+)['"]/g;
  for (const m of clean.matchAll(scalarPattern)) addDeclared(m[1]!);
  if (kind === "js") {
    const arrayPattern = /\b(?:var\s+|let\s+|const\s+)?host\s*[:=]\s*\[([^\]]{0,500})\]/gi;
    for (const m of clean.matchAll(arrayPattern)) {
      for (const q of m[1]!.matchAll(/['"]([^'"\s,]+)['"]/g)) addDeclared(q[1]!);
    }
  }

  // 2) 其余按 URL 出现频次降序
  const counts = new Map<string, { host: string; count: number }>();
  for (const match of clean.match(/https?:\/\/[^\s'"`<>),;]+/gi) ?? []) {
    const host = extractHost(match);
    if (!host || host === scriptHost || IGNORED_HOSTS.has(host.toLowerCase())) continue;
    const key = host.toLowerCase();
    const prev = counts.get(key);
    if (prev) prev.count++;
    else counts.set(key, { host, count: 1 });
  }
  for (const { host } of [...counts.values()].sort((a, b) => b.count - a.count)) {
    if (result.length >= limit) break;
    const key = host.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(host);
  }

  return result.slice(0, limit);
}

/** 从规则源码解析标题、风格与 drpy 结构标记 */
export function parseRuleMeta(text: string, scriptUrl = "", kind: ScriptKind = "js"): RuleMeta {
  const clean = kind === "python" ? stripPythonComments(text) : stripJsComments(text);
  const titleMatch = clean.match(/title\s*[:=]\s*['"]([^'"]{1,60})['"]/i);
  let style: string;
  if (kind === "python") style = "Python 脚本";
  else if (/\$js\.toString\(/.test(clean)) style = "$js.toString";
  else if (/(['"])一级\1\s*:\s*(['"])js:/.test(clean) || /(['"])搜索\1\s*:\s*(['"])js:/.test(clean))
    style = "js: 代码块";
  else if (/\b(home|search|detail)\s*\(/i.test(clean)) style = "函数式";
  else if (
    (clean.includes("一级") && clean.includes(";")) ||
    (clean.includes("搜索") && clean.includes(";"))
  )
    style = "选择器";
  else style = "接口型";
  return {
    host: extractHostFromScript(text, scriptUrl, kind),
    title: titleMatch?.[1] ?? null,
    style,
    isDrpy:
      kind === "js" && /var\s+rule\s*=|let\s+rule\s*=|const\s+rule\s*=|module\.exports/.test(text),
  };
}

/**
 * 取规则源码与元信息，带 10 分钟内存缓存。
 * 检测与解析预览共用，避免同一脚本重复下载。
 */
export async function loadRuleText(
  url: string,
  fetchFn: typeof fetch,
  kind: ScriptKind = "js",
): Promise<{ text: string; meta: RuleMeta; via: string; cached: boolean }> {
  const cacheKey = `${kind}:${url}`;
  const cached = ruleCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return {
      text: cached.text,
      meta: { host: cached.host, title: cached.title, style: cached.style, isDrpy: cached.isDrpy },
      via: "缓存",
      cached: true,
    };
  }
  const fetched = await fetchRuleText(url, fetchFn);
  const meta = parseRuleMeta(fetched.text, url, kind);
  ruleCache.set(cacheKey, { text: fetched.text, ...meta, ts: Date.now() });
  return { text: fetched.text, meta, via: fetched.via, cached: false };
}

/**
 * 预览阶段为 js / python 脚本型爬虫源补充资源站 host（抓脚本内容解析）。
 * jar 与其他类型跳过；脚本抓取失败或内容无可用地址时保持 null，不阻断预览。
 */
export async function enrichSpiderHosts(
  sites: ParsedSiteEntry[],
  fetchFn: typeof fetch,
): Promise<void> {
  const seen = new Set<string>();
  const targets: Array<{ site: ParsedSiteEntry; kind: ScriptKind }> = [];
  for (const site of sites) {
    if (site.type !== 3) continue;
    const kind: ScriptKind | null =
      site.spiderType === "js" ? "js" : site.spiderType === "python" ? "python" : null;
    if (!kind || !/^https?:\/\//i.test(site.api) || seen.has(site.api)) continue;
    seen.add(site.api);
    targets.push({ site, kind });
    if (targets.length >= MAX_SCRIPT_FETCHES) break;
  }

  await Promise.all(
    targets.map(async ({ site, kind }) => {
      try {
        const { meta } = await loadRuleText(site.api, fetchFn, kind);
        if (meta.host) site.host = meta.host;
      } catch {
        // 脚本抓取失败：host 保持 null，不阻断导入预览
      }
    }),
  );
}
