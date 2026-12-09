/**
 * 跨端共享的类型定义与纯函数（TVBox 配置结构、生成/解析逻辑等）。
 * 本包不得引入网络、数据库等副作用依赖——它是纯类型与纯函数的集合。
 */

/** 服务端 ping 端点的响应结构 */
export interface PingResponse {
  status: "ok";
  /** 服务端当前时间（ISO 8601） */
  serverTime: string;
}

/* ------------------------------------------------------------------ */
/* 影视源站点                                                          */
/* ------------------------------------------------------------------ */

/**
 * TVBox 站点接入类型：
 * - 0: XML 采集接口（maccms 传统格式）
 * - 1: JSON 采集接口（苹果CMS V10，最通用）
 * - 3: 爬虫源（jar 类名 / .js 等客户端运行时）
 * - 4: JSON 扩展接口（自建 HTTP API，v2 服务端爬虫的落点）
 */
export const SITE_TYPES = [0, 1, 3, 4] as const;
export type SiteType = (typeof SITE_TYPES)[number];

export const SITE_TYPE_LABELS: Record<SiteType, string> = {
  0: "XML 采集",
  1: "CMS JSON",
  3: "爬虫源",
  4: "JSON 扩展",
};

/** 站点健康状态（票 05 测活开始实际写入） */
export const HEALTH_STATUSES = ["unknown", "ok", "failed"] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

/** 站点最近一次测活结果（列表展示用；从未测过为 null） */
export interface LastCheckInfo {
  ok: boolean;
  latencyMs: number | null;
  reason: string | null;
  checkedAt: string;
}

/** 站点实体（API 传输形态，时间为 ISO 字符串） */
export interface Site {
  id: number;
  name: string;
  type: SiteType;
  url: string;
  /** 官网/门户地址（可选，null 表示未验证） */
  portalUrl: string | null;
  remark: string | null;
  enabled: boolean;
  healthStatus: HealthStatus;
  /** 最近一次测活结果（null 表示从未测过） */
  lastCheck: LastCheckInfo | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSiteInput {
  name: string;
  type: SiteType;
  url: string;
  /** 官网/门户地址（可选） */
  portalUrl?: string;
  remark?: string;
  enabled?: boolean;
}

export type UpdateSiteInput = Partial<CreateSiteInput>;

/* ------------------------------------------------------------------ */
/* TVBox 单仓配置                                                      */
/* ------------------------------------------------------------------ */

/** 单仓配置里的站点条目（TVBox sites[] 元素） */
export interface TvboxSite {
  key: string;
  name: string;
  type: number;
  api: string;
  searchable?: 0 | 1;
  quickSearch?: 0 | 1;
  filterable?: 0 | 1;
  ext?: string;
}

/** 单仓配置里的直播组（票 09 填充） */
export interface TvboxLive {
  name: string;
  type: number;
  url: string;
  epg?: string;
}

/** 单仓配置里的解析器（票 10 填充） */
export interface TvboxParse {
  name: string;
  type: number;
  url: string;
}

/**
 * TVBox 单仓配置结构（以 takagen99 TVBoxOSC 事实标准为基准，
 * 兼容 FongMi 系客户端）。
 */
export interface TvboxRepoConfig {
  spider: string;
  wallpaper?: string;
  sites: TvboxSite[];
  lives: TvboxLive[];
  parses: TvboxParse[];
  rules: unknown[];
  flags: string[];
}

/** flags 默认值（TVBox.md 笔记中的事实标准集合） */
export const DEFAULT_FLAGS = ["youku", "qq", "iqiyi", "m3u8"];

export interface BuildRepoConfigInput {
  /** 仅启用站点；key 由 hub_<id> 生成，保证唯一且稳定 */
  sites: Array<Pick<Site, "id" | "name" | "type" | "url">>;
  lives?: TvboxLive[];
  parses?: TvboxParse[];
  wallpaper?: string;
}

/**
 * 由启用站点列表生成单仓配置。纯函数：不碰网络与数据库。
 * spider 留空（v2 爬虫落地后再填），站点默认全部可搜索/快搜/筛选。
 */
export function buildRepoConfig(input: BuildRepoConfigInput): TvboxRepoConfig {
  return {
    spider: "",
    ...(input.wallpaper ? { wallpaper: input.wallpaper } : {}),
    sites: input.sites.map((s) => ({
      key: `hub_${s.id}`,
      name: s.name,
      type: s.type,
      api: s.url,
      searchable: 1,
      quickSearch: 1,
      filterable: 1,
    })),
    lives: input.lives ?? [],
    parses: input.parses ?? [],
    rules: [],
    flags: [...DEFAULT_FLAGS],
  };
}

/* ------------------------------------------------------------------ */
/* 配置版本与回滚（动态服务模式）                                        */
/* ------------------------------------------------------------------ */

/** 回滚计划：纯计算，不碰数据库 */
export interface RollbackPlan {
  /** 需要重新启用的站点（在快照中启用、当前已停用） */
  enableIds: number[];
  /** 需要停用的站点（快照中不存在、当前启用——含快照之后新增的站） */
  disableIds: number[];
  /** 快照中有、但现在已被删除的站点（无法恢复，仅提示） */
  missingIds: number[];
}

/**
 * 计算把站点启停状态恢复到快照时刻的动作集合。
 * 快照以启用站点 id 集合表达（站点名/URL 等以当前数据为准，不回滚改名）。
 */
export function planRollback(
  currentSites: Array<Pick<Site, "id" | "enabled">>,
  versionSiteIds: number[],
): RollbackPlan {
  const target = new Set(versionSiteIds);
  const currentIds = new Set(currentSites.map((s) => s.id));
  return {
    enableIds: currentSites.filter((s) => target.has(s.id) && !s.enabled).map((s) => s.id),
    disableIds: currentSites.filter((s) => !target.has(s.id) && s.enabled).map((s) => s.id),
    missingIds: versionSiteIds.filter((id) => !currentIds.has(id)),
  };
}

/* ------------------------------------------------------------------ */
/* 配置导入（解析公开接口为可导入站点）                                   */
/* ------------------------------------------------------------------ */

/** 解析出的单个可导入站点条目 */
export interface ParsedSiteEntry {
  name: string;
  type: SiteType;
  api: string;
  ext?: string;
}

export interface ParseConfigResult {
  sites: ParsedSiteEntry[];
  /** 被跳过的条目及原因（不阻断解析） */
  warnings: string[];
}

/**
 * 宽松 JSON 预处理：剥离字符串外的 // 行注释与块注释、清理 } ] 前的尾逗号。
 * 字符串内的 "//"（如 URL "https://…"）原样保留。
 */
function loosenJson(text: string): string {
  // 第一遍：剥注释（字符串感知）
  let out = "";
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i]!;
    if (inString) {
      out += ch;
      if (ch === "\\") {
        out += text[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }

  // 第二遍：清理 } ] 前的尾逗号（字符串感知）
  let result = "";
  i = 0;
  inString = false;
  while (i < out.length) {
    const ch = out[i]!;
    if (inString) {
      result += ch;
      if (ch === "\\") {
        result += out[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      result += ch;
      i++;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j]!)) j++;
      if (out[j] === "}" || out[j] === "]") {
        i++; // 跳过尾逗号
        continue;
      }
    }
    result += ch;
    i++;
  }
  return result;
}

/**
 * 解析 TVBox 单仓配置文本，提取 sites 为可导入条目。
 * 致命问题（非法 JSON / 无 sites 数组）抛 Error；
 * 单条问题（类型非法、空 api 等）跳过并记入 warnings。
 * 同 api 的条目只保留第一条（批内去重）。
 * 社区配置常带 JS 风格注释与尾逗号，先用宽松预处理再按 JSON 解析。
 */
export function parseTvboxConfig(text: string): ParseConfigResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    try {
      raw = JSON.parse(loosenJson(text));
    } catch {
      throw new Error("响应不是合法 JSON，请确认地址指向 TVBox 配置文件");
    }
  }
  const obj = raw as { sites?: unknown; spider?: unknown };
  if (!obj || !Array.isArray(obj.sites)) {
    throw new Error("配置中没有 sites 数组（多仓索引或非 TVBox 配置无法导入）");
  }

  const warnings: string[] = [];
  const seenApis = new Set<string>();
  const sites: ParsedSiteEntry[] = [];

  obj.sites.forEach((entry, index) => {
    const s = entry as { name?: unknown; key?: unknown; type?: unknown; api?: unknown; ext?: unknown };
    const label = typeof s.name === "string" ? s.name : typeof s.key === "string" ? s.key : `第 ${index + 1} 条`;

    if (!SITE_TYPES.includes(s.type as SiteType)) {
      warnings.push(`${label}：type 必须是 ${SITE_TYPES.join("/")}，已跳过`);
      return;
    }
    const type = s.type as SiteType;
    const api = typeof s.api === "string" ? s.api.trim() : "";
    if (!api) {
      warnings.push(`${label}：缺少 api 字段，已跳过`);
      return;
    }
    // 非 URL 形式的 api 仅允许爬虫源（csp_ 类名等）
    if (type !== 3 && !/^https?:\/\//i.test(api)) {
      warnings.push(`${label}：接口地址不是 http(s) URL，已跳过`);
      return;
    }
    if (seenApis.has(api)) {
      warnings.push(`${label}：接口地址重复，已跳过`);
      return;
    }
    seenApis.add(api);
    sites.push({
      name: label,
      type,
      api,
      ext: typeof s.ext === "string" ? s.ext : undefined,
    });
  });

  return { sites, warnings };
}

/* ------------------------------------------------------------------ */
/* 直播源（txt 格式解析 / 序列化 / lives 输出）                           */
/* ------------------------------------------------------------------ */

/** 直播频道（API 传输形态，urls 为多路容错地址） */
export interface LiveChannel {
  id: number;
  name: string;
  urls: string[];
  enabled: boolean;
}

/** 直播频道分组（含频道列表） */
export interface LiveGroup {
  id: number;
  name: string;
  enabled: boolean;
  channels: LiveChannel[];
}

/** txt 解析出的分组（未入库的中间形态） */
export interface ParsedLiveGroup {
  name: string;
  channels: Array<{ name: string; urls: string[] }>;
}

export interface ParseLiveTxtResult {
  groups: ParsedLiveGroup[];
  warnings: string[];
}

/**
 * 解析 TVBox 直播源 txt 格式：
 *   分组名,#genre#
 *   频道名,url1#url2     （# 分隔多路容错地址）
 * - 同分组内同名频道多行出现时合并地址（社区惯例：一行一路源）
 * - 非法行跳过并记入 warnings
 */
export function parseLiveTxt(text: string): ParseLiveTxtResult {
  const warnings: string[] = [];
  const groups: ParsedLiveGroup[] = [];
  let current: ParsedLiveGroup | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const genre = line.match(/^(.+?)\s*,\s*#genre#\s*$/i);
    if (genre) {
      const name = genre[1]!.trim();
      current = groups.find((g) => g.name === name) ?? null;
      if (!current) {
        current = { name, channels: [] };
        groups.push(current);
      }
      continue;
    }

    const channel = line.match(/^([^,#]+?)\s*,\s*(.+)$/);
    if (channel) {
      const name = channel[1]!.trim();
      const urls = channel[2]!
        .split("#")
        .map((u) => u.trim())
        .filter((u) => u && /^https?:\/\//i.test(u));
      if (urls.length === 0) {
        warnings.push(`${name}：无有效 http(s) 地址，已跳过`);
        continue;
      }
      if (!current) {
        warnings.push(`${name}：频道出现在任何分组之前，已跳过`);
        continue;
      }
      const existing = current.channels.find((ch) => ch.name === name);
      if (existing) {
        for (const u of urls) {
          if (!existing.urls.includes(u)) existing.urls.push(u);
        }
      } else {
        current.channels.push({ name, urls });
      }
      continue;
    }

    warnings.push(`无法识别的行已跳过：${line.slice(0, 40)}`);
  }

  return { groups, warnings };
}

/** 序列化为 txt 格式（分组间空行分隔） */
export function serializeLiveTxt(groups: ParsedLiveGroup[]): string {
  return (
    groups
      .map(
        (g) =>
          `${g.name},#genre#\n` +
          g.channels.map((ch) => `${ch.name},${ch.urls.join("#")}`).join("\n"),
      )
      .join("\n\n") + (groups.length ? "\n" : "")
  );
}

/* ------------------------------------------------------------------ */
/* 解析器                                                              */
/* ------------------------------------------------------------------ */

/**
 * TVBox 解析器类型（TVBox.md 笔记）：
 * - 0: url 解析，直接 get 目标地址
 * - 1: json 解析，从返回 json 里取 url
 * - 2: 聚合解析（Json 并发/轮询，url 可为 Serial/Demo 等特殊值）
 * - 3: 嗅探（webview 抓包跳转）
 * - 4: json 扩展嗅探
 */
export const PARSE_TYPES = [0, 1, 2, 3, 4] as const;
export type ParseType = (typeof PARSE_TYPES)[number];

export const PARSE_TYPE_LABELS: Record<ParseType, string> = {
  0: "Url解析",
  1: "Json解析",
  2: "聚合解析",
  3: "嗅探",
  4: "Json扩展嗅探",
};

/** 解析器实体（API 传输形态） */
export interface Parse {
  id: number;
  name: string;
  type: ParseType;
  /** type 2 可为 Serial/Demo 等特殊值，其余通常为 http(s) URL */
  url: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
