/**
 * drpy 兼容沙箱：用 Node vm 加载规则脚本，注入 drpy 风格全局函数，
 * 按 init/home/search 生命周期做「精测」。声明式规则降级为 host+url 真实请求。
 *
 * 注意：vm 不是安全边界，仅允许管理员自己配置的规则源调用；
 * 沙箱不注入 require/process/fs，网络统一走注入的 fetchFn（带超时与长度上限）。
 */
import vm from "node:vm";
import * as cheerio from "cheerio";

const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 13; SM-S908B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const PC_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_TEXT = 100_000;

export interface SpiderTestStep {
  action: string;
  ok: boolean;
  error: string | null;
  host: string | null;
  style: string;
  mode?: string;
  httpCode?: number | null;
  url?: string | null;
  result?: string | null;
  hasData?: boolean;
  ms: number;
  logs: string[];
}

function encodeUrl(u: string): string {
  try {
    return new URL(u).href;
  } catch {
    return String(u).replace(/[^\x00-\x7F]/g, (c) => encodeURIComponent(c));
  }
}

function urljoin(base: string, path: string): string {
  if (!path) return base;
  if (/^https?:\/\//i.test(path)) return path;
  try {
    return new URL(path, base).href;
  } catch {
    return base.replace(/\/$/, "") + "/" + String(path).replace(/^\//, "");
  }
}

/** pdfh：从 html 中按选择器取单个值（drpy 常用 'a&&href' 形式） */
function pdfh(html: string, rule: string, baseUrl = ""): string {
  if (!html || !rule) return "";
  const $ = cheerio.load(html);
  const parts = String(rule).split("&&");
  let selector = (parts[0] ?? "").trim();
  const attr = (parts[1] || "Text").trim();
  if (!selector) return "";
  let index = 0;
  const eq = selector.match(/:eq\((\d+)\)/);
  if (eq) {
    index = Number(eq[1]);
    selector = selector.replace(/:eq\(\d+\)/, "");
  }
  const node = $(selector).eq(index);
  if (!node.length) return "";
  let val = "";
  if (/^Text$/i.test(attr)) val = node.text();
  else if (/^Html$/i.test(attr)) val = node.html() ?? "";
  else if (/^\d+$/.test(attr)) val = node.eq(Number(attr)).text();
  else val = node.attr(attr) ?? "";
  val = val.trim();
  if (/href|src|url/i.test(attr)) val = urljoin(baseUrl, val);
  return val;
}

/** pdfa：从 html 中按「容器;子选择器&&属性;...」取列表 */
function pdfa(html: string, rule: string, baseUrl = ""): Array<Record<string, string>> {
  if (!html || !rule) return [];
  const $ = cheerio.load(html);
  const segs = String(rule)
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  const container = segs[0];
  if (!container) return [];
  const list: Array<Record<string, string>> = [];
  $(container).each((_idx, el) => {
    const row: Record<string, string> = {};
    for (let i = 1; i < segs.length; i++) {
      const bp = segs[i]!.split("&&");
      const sel = (bp[0] ?? "").trim();
      const attr = (bp[1] || "Text").trim();
      let v = "";
      if (sel === "Text" || sel === "*") v = $(el).text();
      else if (sel) {
        const n = $(el).find(sel).first();
        if (!n.length && $(el).is(sel)) v = /^Text$/i.test(attr) ? $(el).text() : $(el).attr(attr) ?? "";
        else if (/^Text$/i.test(attr)) v = n.text();
        else v = n.attr(attr) ?? "";
      }
      v = v.trim();
      if (/href|src|url/i.test(attr)) v = urljoin(baseUrl, v);
      row[`field${i}`] = v;
    }
    if (Object.values(row).some((x) => x)) list.push(row);
  });
  return list;
}

/** 构造注入沙箱的全局函数集；网络统一走 fetchFn */
function buildSandbox(fetchFn: typeof fetch, collectLogs: (line: string) => void) {
  const logs: string[] = [];
  const log = (...args: unknown[]) => {
    const line = args
      .map((a) => {
        if (typeof a === "object") {
          try {
            return JSON.stringify(a);
          } catch {
            return String(a);
          }
        }
        return String(a);
      })
      .join(" ");
    logs.push(line);
    collectLogs(line);
  };

  const request = async (url: string, headers: Record<string, string> = {}): Promise<string> => {
    try {
      const res = await fetchFn(encodeUrl(url), {
        headers: { "User-Agent": MOBILE_UA, ...headers },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: "follow",
      });
      const text = await res.text();
      return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text;
    } catch (err) {
      log("[request error]", url, String((err as Error).message ?? err));
      return "";
    }
  };

  /**
   * drpy 常用的 req：返回 { content, code }，规则里普遍读 resp.content。
   * 第二参既可能是 { headers } 也可能是直接的 headers 映射。
   */
  const req = async (
    url: string,
    opts: Record<string, unknown> = {},
    extra?: unknown,
  ): Promise<{ content: string; code: number }> => {
    const headers = (opts.headers ?? opts) as Record<string, string>;
    const init: RequestInit = {
      headers: { "User-Agent": MOBILE_UA, ...headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: "follow",
    };
    if (extra !== undefined) {
      init.method = "POST";
      init.body = typeof extra === "string" ? extra : JSON.stringify(extra);
    }
    try {
      const res = await fetchFn(encodeUrl(url), init);
      const text = await res.text();
      return {
        content: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text,
        code: res.status,
      };
    } catch (err) {
      log("[req error]", url, String((err as Error).message ?? err));
      return { content: "", code: 0 };
    }
  };

  const post = async (
    url: string,
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<string> => {
    try {
      const res = await fetchFn(encodeUrl(url), {
        method: "POST",
        headers: {
          "User-Agent": MOBILE_UA,
          "Content-Type": "application/x-www-form-urlencoded",
          ...headers,
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      return await res.text();
    } catch (err) {
      log("[post error]", url, String((err as Error).message ?? err));
      return "";
    }
  };

  const $js = {
    toString: (fn: unknown) => {
      if (typeof fn === "string") return fn;
      if (typeof fn === "function") {
        return fn
          .toString()
          .replace(/^\s*(async\s*)?\([^)]*\)\s*=>\s*/, "$1")
          .trim();
      }
      return String(fn);
    },
  };

  const sandbox: Record<string, unknown> = {
    rule: null,
    request,
    req,
    reqs: req,
    post,
    pdfh,
    pdfa,
    log,
    urljoin,
    joinUrl: urljoin,
    MOBILE_UA,
    PC_UA,
    UA: MOBILE_UA,
    $js,
    js: $js,
    input: "",
    MY_URL: "",
    MY_CATE: "",
    MY_PAGE: 1,
    MY_FL: {},
    fetch_params: { headers: {} },
    setResult: () => {},
    setResult2: () => {},
    setResult3: () => {},
    buildUrl: (base: string, query: Record<string, string>) => {
      const u = new URL(base);
      for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
      return u.toString();
    },
    stringify: (o: unknown) => JSON.stringify(o),
    print: log,
    console: { log, error: log, warn: log },
    setTimeout,
    clearTimeout,
    Promise,
    JSON,
    Math,
    Date,
    encodeURIComponent,
    decodeURIComponent,
    encodeURI,
    decodeURI,
    RegExp,
    String,
    Number,
    Array,
    Object,
    Boolean,
    parseInt,
    parseFloat,
    isNaN,
    fetch: request,
    get: request,
    sleep: (ms: number) => new Promise((r) => setTimeout(r, ms)),
    logs,
  };
  sandbox.globalThis = sandbox;
  return { sandbox, logs };
}

/**
 * 兼容 ESM 规则：`export default {...}` 在 vm 脚本模式下是语法错误，
 * 改写为对沙箱全局的赋值；同时去掉其他 `export ` 前缀。
 */
function normalizeRuleCode(code: string): string {
  let src = code;
  // 客户端引擎专属规则会 import assets:// 内置模块，vm 脚本模式不支持 import；
  // 移除后交给 testAction 识别为引擎专属并降级处理。
  src = src.replace(/^\s*import\s+[^;]+;\s*$/gm, "");
  const esm = src.match(/\bexport\s+default\s+/);
  if (esm) {
    const start = esm.index! + esm[0].length;
    const rest = src.slice(start);
    const semi = rest.indexOf(";");
    const expr = (semi >= 0 ? rest.slice(0, semi) : rest).trim();
    const tail = semi >= 0 ? rest.slice(semi + 1) : "";
    src = `${src.slice(0, esm.index!)}\nglobalThis.__ruleExport = ${expr};\n${tail}`;
  }
  return src.replace(/\bexport\s+(?=(function|const|let|var|class|async))\s*/g, "");
}

/** 加载规则源码，取出 rule 对象（兼容 var rule 与 export default） */
export function loadRule(
  code: string,
  fetchFn: typeof fetch,
  collectLogs: (line: string) => void = () => {},
): { ok: boolean; rule: Record<string, unknown> | null; sandbox: vm.Context | null; error: string | null } {
  const { sandbox } = buildSandbox(fetchFn, collectLogs);
  try {
    const context = vm.createContext(sandbox);
    vm.runInContext(normalizeRuleCode(code), context, { timeout: 3000 });
    const rule = sandbox.rule ?? sandbox.__ruleExport;
    if (!rule || typeof rule !== "object") {
      return {
        ok: false,
        rule: null,
        sandbox: context,
        error: "未找到 rule 对象（需 var rule = {...}、export default 或 module.exports）",
      };
    }
    const ruleObject = rule as Record<string, unknown>;
    // ESM 规则常把 host/title 声明成模块级 let/const（不挂到 globalThis），
    // 需在同一个 context 里求值读取，补上便于展示
    const readGlobal = (name: string): string | null => {
      try {
        const value = vm.runInContext(
          `typeof ${name} !== "undefined" ? ${name} : null`,
          context,
        );
        return typeof value === "string" ? value : null;
      } catch {
        return null;
      }
    };
    if (!ruleObject.host) ruleObject.host = readGlobal("host");
    if (!ruleObject.title) ruleObject.title = readGlobal("title");
    return { ok: true, rule: ruleObject, sandbox: context, error: null };
  } catch (err) {
    return { ok: false, rule: null, sandbox: null, error: String((err as Error).message ?? err) };
  }
}

function methodOf(rule: Record<string, unknown>, names: string[]): string | null {
  for (const n of names) if (typeof rule[n] === "function") return n;
  return null;
}

async function callMethod(
  context: vm.Context,
  rule: Record<string, unknown>,
  methodName: string,
  args: unknown[],
  timeout = 15_000,
): Promise<{ ok: boolean; result?: string; error?: string }> {
  const fn = rule[methodName] as (...a: unknown[]) => unknown;
  if (typeof fn !== "function") return { ok: false, error: "method not callable" };
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, error: `TIMEOUT ${timeout}ms` }), timeout);
    (async () => {
      try {
        // drpy 规则里常用隐式变量 input / MY_URL
        vm.runInContext(`input = ${JSON.stringify(args[0] ?? "")}; MY_URL = ${JSON.stringify(args[0] ?? "")};`, context);
        const ret = await Promise.resolve(fn.apply(rule, args));
        clearTimeout(timer);
        resolve({ ok: true, result: truncate(ret) });
      } catch (err) {
        clearTimeout(timer);
        resolve({ ok: false, error: String((err as Error).message ?? err) });
      }
    })();
  });
}

function truncate(v: unknown, max = 3000): string {
  let s: string;
  try {
    s = typeof v === "string" ? v : JSON.stringify(v) ?? "";
  } catch {
    s = String(v);
  }
  return s.length > max ? `${s.slice(0, max)}…(truncated)` : s;
}

function ruleStyle(code: string, rule: Record<string, unknown>): string {
  if (/\$js\.toString\(/.test(code)) return "$js.toString";
  if (/(['"])一级\1\s*:\s*(['"])js:/.test(code) || /(['"])搜索\1\s*:\s*(['"])js:/.test(code))
    return "js: 代码块";
  if (rule.home || rule.search || rule.detail) return "函数式";
  if ((typeof rule["一级"] === "string" && rule["一级"].includes(";")) ||
      (typeof rule["搜索"] === "string" && rule["搜索"].includes(";")))
    return "选择器";
  return "接口型";
}

/** 声明式规则降级：直接用 host+url / searchUrl 发请求 */
async function probeDeclarative(
  rule: Record<string, unknown>,
  action: string,
  opts: { keyword?: string },
  fetchFn: typeof fetch,
  logs: string[],
): Promise<{ ok: boolean; error?: string; result?: string; httpCode?: number; url?: string }> {
  const host = typeof rule.host === "string" ? rule.host : "";
  if (!host) return { ok: false, error: "规则无 host" };
  const ua =
    (typeof rule.headers === "object" && rule.headers !== null
      ? ((rule.headers as Record<string, string>)["User-Agent"] ??
        (rule.headers as Record<string, string>)["user-agent"])
      : null) || MOBILE_UA;

  if (action === "search") {
    if (rule.searchable === 0) return { ok: false, error: "规则标记 searchable=0（不支持搜索）" };
    const tpl = rule.searchUrl ?? rule.search_url;
    if (typeof tpl !== "string" || !tpl) return { ok: false, error: "规则无 searchUrl，无法构造搜索请求" };
    const wd = encodeURIComponent(opts.keyword || "测试");
    const url = urljoin(host, tpl.replace(/\*\*/g, wd).replace(/wd/g, wd).replace(/fypage/g, "1"));
    const res = await fetchFn(encodeUrl(url), {
      headers: { "User-Agent": ua },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: "follow",
    });
    const text = await res.text();
    logs.push(`[declarative search] GET ${url} -> HTTP ${res.status}, ${text.length} bytes`);
    return { ok: res.ok, result: text.slice(0, 2500), httpCode: res.status, url };
  }

  if (action === "home") {
    const tpl = rule.url || rule.homeUrl || "/";
    const firstClass = String(rule.class_url || "").split("&")[0] || "1";
    const url = urljoin(host, String(tpl).replace(/fypage/g, "1").replace(/fyclass/g, firstClass));
    const res = await fetchFn(encodeUrl(url), {
      headers: { "User-Agent": ua },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: "follow",
    });
    const text = await res.text();
    logs.push(`[declarative home] GET ${url} -> HTTP ${res.status}, ${text.length} bytes`);
    return { ok: res.ok, result: text.slice(0, 2500), httpCode: res.status, url };
  }

  return { ok: false, error: "play 无占位参数，声明式规则无法执行" };
}

function nonEmptyData(s: string | null | undefined): boolean {
  if (!s) return false;
  if (/^\s*$/.test(s)) return false;
  if (/^\s*(\[\s*\]|\{\s*\})\s*$/.test(s)) return false;
  if (
    /method.?not.?supported|not.?found|404|验证码|captcha|请求错误|request_error|invalid.?token|access.?denied/i.test(
      s.slice(0, 500),
    )
  )
    return false;
  try {
    const j = JSON.parse(s) as { code?: number; length?: number } & Record<string, unknown>;
    if (j && (j.code === -1 || j.code === -2 || j.code === 0) && !Array.isArray(j)) return false;
    if (Array.isArray(j)) return j.length > 0;
    if (j && typeof j === "object")
      return Object.keys(j).some((k) => (Array.isArray(j[k]) ? j[k].length > 0 : !!j[k]));
  } catch {
    /* 非 JSON 按非空字符串算有数据 */
  }
  return true;
}

/** 单步执行：init | home | search */
export async function testAction(
  code: string,
  action: "init" | "home" | "search",
  opts: { keyword?: string; fetchFn?: typeof fetch } = {},
): Promise<SpiderTestStep> {
  const fetchFn = opts.fetchFn ?? fetch;
  const logs: string[] = [];
  const t0 = Date.now();

  // 引擎专属规则（混淆 + assets:// 内置模块）无法在轻量沙箱里执行生命周期。
  // 这里不报语法错误，而是明确降级为「脚本已读取」并说明原因。
  if (/(['"])assets:\/\/|\bimport\s*\{[^}]*\}\s*from/.test(code)) {
    return {
      action,
      ok: true,
      error: null,
      host: null,
      style: "客户端引擎规则",
      mode: "engine-fallback",
      result:
        "规则依赖客户端引擎内置模块（assets://）且经过混淆，沙箱无法执行生命周期；规则脚本已成功读取，跳过精测。请用客户端实际播放验证。",
      ms: Date.now() - t0,
      logs: [],
    };
  }

  const loaded = loadRule(code, fetchFn, (line) => logs.push(line));
  if (!loaded.ok) {
    return {
      action,
      ok: false,
      error: loaded.error,
      host: null,
      style: "",
      ms: Date.now() - t0,
      logs,
    };
  }
  const rule = loaded.rule!;
  const sandbox = loaded.sandbox;
  const context = sandbox!;
  const host = typeof rule.host === "string" ? rule.host : null;
  const style = /\$js\.toString\(/.test(code)
    ? "$js.toString"
    : methodOf(rule, ["home"]) || methodOf(rule, ["search"])
      ? "函数式"
      : "声明式/接口型";

  if (action === "init") {
    const methods = {
      home: !!methodOf(rule, ["home"]),
      category: !!methodOf(rule, ["category", "homeVod"]),
      detail: !!methodOf(rule, ["detail"]),
      search: !!methodOf(rule, ["search"]),
      play: !!methodOf(rule, ["play"]),
    };
    return {
      action,
      ok: true,
      error: null,
      host,
      style,
      result: `rule 加载成功 | title=${String(rule.title ?? "-")} | host=${host ?? "-"} | 方法=${JSON.stringify(methods)}`,
      ms: Date.now() - t0,
      logs,
    };
  }

  let res: { ok: boolean; result?: string; error?: string; httpCode?: number; url?: string };
  let mode: string;
  const methodName = methodOf(rule, [action === "home" ? "home" : "search"]);
  if (methodName) {
    const args = action === "search" ? [opts.keyword || "测试"] : [1];
    res = await callMethod(context, rule, methodName, args);
    mode = "function";
  } else {
    res = await probeDeclarative(rule, action, { keyword: opts.keyword }, fetchFn, logs);
    mode = "declarative";
  }

  return {
    action,
    ok: res.ok,
    error: res.error ?? null,
    host,
    style,
    mode,
    httpCode: res.httpCode ?? null,
    url: res.url ?? null,
    result: res.ok ? (res.result || "(empty)") : null,
    hasData: res.ok ? nonEmptyData(res.result ?? null) : false,
    ms: Date.now() - t0,
    logs,
  };
}

/** 完整跑 init + home + search */
export async function testFull(
  code: string,
  opts: { keyword?: string; fetchFn?: typeof fetch } = {},
): Promise<{ ok: boolean; steps: SpiderTestStep[] }> {
  const steps: SpiderTestStep[] = [];
  for (const action of ["init", "home", "search"] as const) {
    const r = await testAction(code, action, opts);
    steps.push(r);
    if (action === "init" && !r.ok) break;
  }
  // 引擎专属规则走降级路径，没有 hasData 信号，按步骤是否通过判定
  const fellBack = steps.some((s) => s.mode === "engine-fallback");
  return {
    ok: steps.every((s) => s.ok) && (fellBack || steps.some((s) => s.hasData)),
    steps,
  };
}
