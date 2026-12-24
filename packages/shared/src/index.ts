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

/**
 * type=3 爬虫源的引擎分类。客户端按 api 形态选择运行时，五种值与其一一对应；
 * 社区细分（drpy/XBPQ/XYQ/XPath 等）仍落在引擎内，用自由文本标签表达。
 */
export const SPIDER_TYPES = ["js", "python", "java", "http", "unknown"] as const;
export type SpiderType = (typeof SPIDER_TYPES)[number];

/** 脚本型爬虫：可抓脚本文本解析资源站 host 做基础检测 */
export const SCRIPT_SPIDER_TYPES = ["js", "python"] as const;

export const SPIDER_TYPE_LABELS: Record<SpiderType, string> = {
  js: "JavaScript 脚本",
  python: "Python 脚本",
  java: "Java JAR",
  http: "HTTP 爬虫",
  unknown: "未知/其它",
};

/** 作为一级类型下的子类展示时的简短名称（表格徽章、类型树子节点） */
export const SPIDER_TYPE_SHORT_LABELS: Record<SpiderType, string> = {
  js: "JS",
  python: "Python",
  java: "Java",
  http: "HTTP",
  unknown: "未知",
};

/** Java 接口与其所属 Jar 之间的连接符号，表示「接口 → 所属 Jar」的从属关系 */
export const JAR_LINK_SYMBOL = "→";

/**
 * 按 api 形态推断爬虫引擎，规则与 FongMi/CatVod 客户端一致：
 * http…/spider/ → .py → .js → csp_ → unknown。
 * 去 query/hash 后判断，避免 ?x=.js 之类误命中。纯函数。
 */
export function inferSpiderType(api: string): SpiderType {
  const clean = (api ?? "").trim().split(/[?#]/)[0]!.toLowerCase();
  if (!clean) return "unknown";
  if (/^https?:\/\/.*\/spider\//.test(clean)) return "http";
  if (clean.includes(".py")) return "python";
  if (clean.includes(".js")) return "js";
  if (clean.startsWith("csp_")) return "java";
  return "unknown";
}

/** 站点健康状态（票 05 检测开始实际写入） */
export const HEALTH_STATUSES = ["unknown", "ok", "failed"] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

/** 站点最近一次检测结果（列表展示用；从未测过为 null） */
export interface LastCheckInfo {
  ok: boolean;
  latencyMs: number | null;
  reason: string | null;
  checkedAt: string;
}

/* ------------------------------------------------------------------ */
/* 来源与上架状态                                                      */
/* ------------------------------------------------------------------ */

/** 上架 / 下架：数据是否经人工确认无误的整理状态，适用于站点、站点接口、频道、频道组 */
export const LISTING_STATUSES = ["listed", "unlisted"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/** 可作为导入来源的外部源类型：外部数据源（配置地址）与外部直播源 */
export const SOURCE_REF_TYPES = ["external-config", "external-live-source"] as const;
export type SourceRefType = (typeof SOURCE_REF_TYPES)[number];

/**
 * 来源：数据的取得身份。kind=manual 为管理员手动添加；kind=import 为从外部源解析导入，
 * ref 为外部源标识（`<类型>:<id>`），name 为导入或修改当时的外部源展示名快照。
 * 存量数据没有来源记录，API 中以 null 表示。
 */
export interface DataSource {
  kind: "manual" | "import";
  ref: string | null;
  name: string | null;
}

/** 来源的写入形态：null 清空来源；"manual" 手动添加；对象表示从指定外部源导入 */
export type DataSourceInput = null | "manual" | { type: SourceRefType; id: number };

/** 真实站点（互联网影视资源站）：以 host 为身份，下挂多个站点接口 */
export interface ResourceSite {
  id: number;
  /** 资源站身份：域名[:端口]（小写） */
  host: string;
  /** TVBox 站点列表展示名，允许重复 */
  name: string;
  /** 检测时抓取到的站点图标地址（http(s) URL）；null 表示未抓到 */
  iconUrl: string | null;
  remark: string | null;
  /** 代表该站点的默认接口 id；未设置时按创建最早的接口取用 */
  defaultInterfaceId: number | null;
  /** 已关联的接口条数 */
  interfaceCount: number;
  healthStatus: HealthStatus;
  /** 最近一次检测结果（null 表示从未测过） */
  lastCheck: LastCheckInfo | null;
  /** 来源；null 表示存量数据未记录 */
  source: DataSource | null;
  /** 上架 / 下架状态 */
  listingStatus: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

/** 站点详情：站点实体 + 其下挂载的接口列表 */
export interface ResourceSiteDetail {
  site: ResourceSite;
  interfaces: Site[];
}

/** 站点接口实体（API 传输形态，时间为 ISO 字符串）。是否进某方案的配置由方案成员关系决定 */
export interface Site {
  id: number;
  name: string;
  type: SiteType;
  url: string;
  remark: string | null;
  /** 扩展参数（透传给爬虫/解析接口；JSON 字符串或地址） */
  ext: string | null;
  /** Java 站点接口绑定的 Jar 包 id；null 表示未绑定 */
  jarId: number | null;
  /** type=3 爬虫源的引擎分类；非爬虫源为 null */
  spiderType: SpiderType | null;
  /** js 爬虫源从规则脚本解析出的资源站地址；null 表示未解析或 jar 类型 */
  host: string | null;
  /** 所属真实站点 id；null 表示未关联 */
  siteId?: number | null;
  /** 所属真实站点名称；null 表示未关联 */
  siteName?: string | null;
  /** 来源；null 表示存量数据未记录 */
  source: DataSource | null;
  /** 上架 / 下架状态 */
  listingStatus: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSiteInput {
  name: string;
  type: SiteType;
  url: string;
  remark?: string;
  /** 扩展参数（可选，透传给爬虫/解析接口） */
  ext?: string | null;
  /** Java 站点接口绑定的 Jar 包 id；null 表示解除绑定 */
  jarId?: number | null;
  /** type=3 爬虫源的引擎分类；非爬虫源传 null 或省略 */
  spiderType?: SpiderType | null;
  /** 所属真实站点；显式传 null 表示解除关联，省略则按 host 自动匹配 */
  siteId?: number | null;
  /** 来源；新建省略时记为手动添加，编辑省略时保持不变 */
  source?: DataSourceInput;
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
  hide?: 0 | 1;
  ext?: string;
  jar?: string;
  categories?: string[];
  style?: string;
  playerUrl?: string;
  playerType?: number;
  clickSelector?: string;
}

/** 单仓配置里的直播组（票 09 填充） */
export interface TvboxLive {
  name: string;
  type: number;
  url: string;
  epg?: string;
  playerType?: number;
}

/** 单仓配置 lives 的内置形式：直接在配置里写分组与频道 */
export interface TvboxLiveBuiltin {
  group: string;
  channels: Array<{ name: string; urls: string[] }>;
}

/** lives 数组条目：外部订阅形式或内置分组形式 */
export type TvboxLiveEntry = TvboxLive | TvboxLiveBuiltin;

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
  lives: TvboxLiveEntry[];
  parses: TvboxParse[];
  rules: unknown[];
  flags: string[];
}

/** flags 默认值（TVBox.md 笔记中的事实标准集合） */
export const DEFAULT_FLAGS = ["youku", "qq", "iqiyi", "m3u8"];

/** buildRepoConfig 的单站点入参：站点级属性 + 已合并的方案级覆盖 */
export interface SiteConfigInput {
  id: number;
  name: string;
  type: SiteType;
  url: string;
  ext?: string | null;
  jar?: string | null;
  /** 方案级覆盖（已与默认值合并）：分类/风格/展示开关/播放设置 */
  categories?: string[];
  style?: string | null;
  searchable?: 0 | 1;
  quickSearch?: 0 | 1;
  filterable?: 0 | 1;
  hide?: 0 | 1;
  playerType?: number | null;
  playerUrl?: string | null;
  clickSelector?: string | null;
}

export interface BuildRepoConfigInput {
  /** 方案成员站点；key 由 hub_<id> 生成，保证唯一且稳定 */
  sites: SiteConfigInput[];
  lives?: TvboxLiveEntry[];
  parses?: TvboxParse[];
  /** 方案搭配的 flags（未提供时用 DEFAULT_FLAGS 兜底，保持旧行为） */
  flags?: string[];
  wallpaper?: string;
  /** 方案搭配的 spider jar 地址（未提供时留空，v2 爬虫落点） */
  spider?: string;
}

/**
 * 由方案成员生成单仓配置。纯函数：不碰网络与数据库。
 * 搜索开关默认全开（与旧行为一致），hide 默认 0；空值可选字段不输出，
 * 交由 TVBox 客户端使用默认值。
 */
export function buildRepoConfig(input: BuildRepoConfigInput): TvboxRepoConfig {
  return {
    spider: input.spider ?? "",
    ...(input.wallpaper ? { wallpaper: input.wallpaper } : {}),
    sites: input.sites.map((s): TvboxSite => ({
      key: `hub_${s.id}`,
      name: s.name,
      type: s.type,
      api: s.url,
      searchable: s.searchable ?? 1,
      quickSearch: s.quickSearch ?? 1,
      filterable: s.filterable ?? 1,
      ...(s.hide ? { hide: 1 as const } : {}),
      ...(s.ext ? { ext: s.ext } : {}),
      ...(s.jar ? { jar: s.jar } : {}),
      ...(s.categories?.length ? { categories: s.categories } : {}),
      ...(s.style ? { style: s.style } : {}),
      ...(s.playerType != null ? { playerType: s.playerType } : {}),
      ...(s.playerUrl ? { playerUrl: s.playerUrl } : {}),
      ...(s.clickSelector ? { clickSelector: s.clickSelector } : {}),
    })),
    lives: input.lives ?? [],
    parses: input.parses ?? [],
    rules: [],
    flags: input.flags ?? [...DEFAULT_FLAGS],
  };
}

/* ------------------------------------------------------------------ */
/* 配置版本与回滚（动态服务模式）                                        */
/* ------------------------------------------------------------------ */

/** 回滚计划：纯计算，不碰数据库 */
export interface RollbackPlan {
  /** 需要加入默认方案成员的站点（在快照中、当前不是成员且仍存在） */
  addIds: number[];
  /** 需要移出默认方案成员的站点（快照中不存在、当前是成员） */
  removeIds: number[];
  /** 快照中有、但现在已被删除的站点（无法恢复，仅提示） */
  missingIds: number[];
}

/**
 * 计算把默认方案成员集合恢复到快照时刻的动作集合。
 * 快照以成员站点 id 集合表达（站点名/URL 等以当前数据为准，不回滚改名）。
 * @param existingSiteIds 当前仍存在的站点 id 全集（用于识别 missingIds）
 * @param currentMemberSiteIds 当前默认方案的成员站点 id 集合
 * @param versionSiteIds 快照中的成员站点 id 集合
 */
export function planRollback(
  existingSiteIds: number[],
  currentMemberSiteIds: number[],
  versionSiteIds: number[],
): RollbackPlan {
  const existing = new Set(existingSiteIds);
  const current = new Set(currentMemberSiteIds);
  const target = new Set(versionSiteIds);
  return {
    addIds: versionSiteIds.filter((id) => existing.has(id) && !current.has(id)),
    removeIds: currentMemberSiteIds.filter((id) => !target.has(id)),
    missingIds: versionSiteIds.filter((id) => !existing.has(id)),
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
  /** 资源站 host（域名[:端口]）；type=3 爬虫源留空，由服务端读取脚本内容补充 */
  host: string | null;
  /** 扩展参数（透传给爬虫/解析接口） */
  ext?: string;
  /** 站点自有的 jar 包地址（保留 ;md5;hash 后缀）；区别于含全局回退的 jarUrl */
  jar?: string | null;
  /** type=3 的引擎推断值；仅导入预览展示，执行时服务端重新推断 */
  spiderType?: SpiderType | null;
  /** java 站点有效 jar 地址（站点 jar 优先，否则顶层 spider 全局 jar）；非 java 为 null */
  jarUrl?: string | null;
  /** Java 接口解析出的 Jar 包绑定；非 java 或无法绑定（无效接口）为 null */
  jarBinding?: {
    url: string;
    md5: string | null;
    suffix: string;
    /** 绑定来源：接口自带 jar / 配置顶层全局 jar */
    source: "site" | "global";
  } | null;
}

/** 解析出的外部订阅直播条目（TVBox lives 元素：name + url，可带 type/epg/playerType） */
export interface ParsedLiveEntry {
  name: string;
  url: string;
  type?: string;
  epg?: string;
  playerType?: number;
}

/** 解析出的单个解析器条目 */
export interface ParsedParseEntry {
  name: string;
  type: ParseType;
  url: string;
}

/** 解析出的单个 Jar 包条目（url 为干净地址，md5 独立拆出，suffix 为原始后缀便于回拼） */
export interface ParsedSpiderEntry {
  name: string;
  /** 干净地址（不含 ;md5;hash 后缀） */
  url: string;
  /** 从后缀拆出的 md5；无有效值时为 null */
  md5: string | null;
  /** 原始分号后缀，输出时逐字节回拼 */
  suffix: string;
  /** jar 来源：顶层 spider / 站点 jar / 直播 jar */
  source?: "spider" | "site" | "live";
  /** 来源名（站点或直播条目名），顶层 spider 无 */
  detail?: string;
}

export interface ParseConfigResult {
  sites: ParsedSiteEntry[];
  /** 直播源条目（票 21 起提取；旧调用方按需取用） */
  lives: ParsedLiveEntry[];
  /** 内置 JSON lives 条目解析出的频道组（与外部订阅条目分开） */
  builtinLiveGroups: ParsedLiveGroup[];
  /** 解析器条目（票 21 起提取） */
  parses: ParsedParseEntry[];
  /** spider jar 条目（票 25 起提取；名称从 URL 文件名派生） */
  spiders: ParsedSpiderEntry[];
  /** 被跳过的条目及原因（不阻断解析） */
  warnings: string[];
}

/** #185 重复导入的身份字段：仅地址类三项，精确字符串比对 */
export type DuplicateIdentityField = "接口地址" | "站点地址" | "线路地址";

/** #185 命中已有身份而跳过的一条明细：给出命中字段值及已有条目定位信息 */
export interface ImportSkippedDuplicate {
  field: DuplicateIdentityField;
  /** 命中的精确字段值（原样展示，不做归一化） */
  value: string;
  existingKind: "站点接口" | "外部直播源" | "频道";
  /** 已有条目的名称，便于在列表中定位 */
  existingName: string;
  /** 已有条目的 id，便于精确定位 */
  existingId: number;
  /** 本次导入条目名称（有则带上，便于对照） */
  name?: string;
}

/** 跳过明细的可读单行：给出命中字段值及已有条目定位（名称 + id） */
export function formatImportSkipDetail(d: ImportSkippedDuplicate): string {
  const prefix = d.name ? `${d.name}：` : "";
  return `${prefix}${d.field}已存在（${d.value}）→ ${d.existingKind}「${d.existingName}」(#${d.existingId})`;
}

/* ------------------------------------------------------------------ */
/* 外部配置源（票 19：保存的 TVBox 配置地址收藏夹）                       */
/* ------------------------------------------------------------------ */

/** 地址级检测状态（外部数据源记录只持久化最近一次，不存历史） */
export const EXTERNAL_CHECK_STATUSES = ["unknown", "ok", "fail"] as const;
export type ExternalCheckStatus = (typeof EXTERNAL_CHECK_STATUSES)[number];

/** 外部配置源实体（API 传输形态，时间为 ISO 字符串；null 表示从未检测） */
export interface ExternalConfig {
  id: number;
  name: string;
  url: string;
  remark: string | null;
  lastCheckStatus: ExternalCheckStatus;
  /** 成功时记录解析出的站点数 */
  lastCheckSiteCount: number | null;
  /** 失败时的原因摘要 */
  lastCheckReason: string | null;
  lastCheckedAt: string | null;
  /** 最近一次检测的响应耗时（毫秒，抓取到解析完成；失败路径也记，从未检测为 null） */
  lastCheckLatencyMs: number | null;
  /** 是否已有拉取快照（列表用；原文不随列表返回，避免大字段） */
  hasConfigJson: boolean;
  /** 最近一次拉取的配置原文（null = 从未拉取）；列表不返回大字段，由 /raw 端点单独读取 */
  lastConfigJson: string | null;
  /** 最近一次拉取来源（直连 / 镜像名） */
  lastFetchVia: string | null;
  /** 最近一次拉取时间（ISO 8601） */
  lastFetchedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateExternalConfigInput {
  name: string;
  url: string;
  remark?: string;
}

export type UpdateExternalConfigInput = Partial<CreateExternalConfigInput>;

/** 地址级检测响应：地址可达且能解析时返回站点数 */
export interface ExternalConfigCheckResult {
  ok: boolean;
  siteCount: number | null;
  reason: string | null;
  /** 本次检测的响应耗时（毫秒，从发起抓取到解析完成；失败路径也记） */
  latencyMs: number;
  /** 抓取来源标签（直连 / 镜像名），成功时才有 */
  via?: string;
}

/* ------------------------------------------------------------------ */
/* 站点级批量检测（票 19：不依赖站点 id，解析出的站点导入前可用）          */
/* ------------------------------------------------------------------ */

export interface BatchSiteCheckItem {
  type: SiteType;
  api: string;
  /** 已知首选资源站 host（有值时作为首选候选优先探测） */
  host?: string | null;
  /** type=3 爬虫引擎分类；省略时服务端按 api 推断 */
  spiderType?: string | null;
}

export interface BatchSiteCheckRequest {
  /** 单次最多 100 条，防止一次请求拖垮上游 */
  checks: BatchSiteCheckItem[];
}

/** 目标资源站候选及其可达性 */
export interface TargetHostResult {
  host: string;
  ok: boolean;
  latencyMs: number;
}

/** 逐条回显探测结果（与请求顺序一致；不写 sites / health_checks 表） */
export interface BatchSiteCheckResultItem {
  type: SiteType;
  api: string;
  ok: boolean;
  latencyMs: number;
  reason: string | null;
  /** 目标资源站：脚本型爬虫为解析出的全部疑似目标站，其它类型为接口 host */
  targetHosts: TargetHostResult[];
}

/** JSON 合法转义字符；其余反斜杠按 JSON5 的 NonEscapeCharacter 处理（见 loosenJson） */
const JSON_ESCAPE_CHARS = new Set(['"', "\\", "/", "b", "f", "n", "r", "t", "u"]);

/**
 * 宽松 JSON 预处理：剥离字符串外的 // 行注释与块注释、清理 } ] 前的尾逗号，
 * 并把 JS 风格的非法转义（如社区配置里的 \'、\(）按 JSON5 规则当作字面字符，
 * 以及字符串内的原始换行/制表符转为合法转义。
 * 字符串内的 "//"（如 URL "https://…"）原样保留。
 */
function loosenJson(text: string): string {
  // 第一遍：剥注释 + 规整转义（字符串感知）
  let out = "";
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i]!;
    if (inString) {
      if (ch === "\\") {
        const next = text[i + 1];
        if (next === undefined) break;
        if (JSON_ESCAPE_CHARS.has(next)) {
          out += ch + next;
          i += 2;
          continue;
        }
        // JSON5：非法转义按字面字符处理；反斜杠 + 换行视为续行
        if (next === "\r" && text[i + 2] === "\n") {
          i += 3;
          continue;
        }
        if (next === "\n" || next === "\r") {
          i += 2;
          continue;
        }
        out += next;
        i += 2;
        continue;
      }
      // 字符串内未转义的控制字符（社区配置里常见的折行）按 \n 转义，否则 JSON.parse 报错
      if (ch === "\n") {
        out += "\\n";
        i++;
        continue;
      }
      if (ch === "\r") {
        out += text[i + 1] === "\n" ? "\\n" : "\\r";
        i += text[i + 1] === "\n" ? 2 : 1;
        continue;
      }
      if (ch === "\t") {
        out += "\\t";
        i++;
        continue;
      }
      out += ch;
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
 * 把相对地址按配置源地址补全为绝对地址（TVBox 客户端同语义）。
 * - 绝对地址（含任意 scheme）原样返回；
 * - 非路径形态（如 csp_ 类名、解析器 type 2 的 Serial/Demo 等特殊值）原样返回；
 * - 形如 ./x、../x、/x 或含 / 的相对路径按 baseUrl 补全；无有效 baseUrl 或补全失败时原样返回。
 * 纯函数，不抛异常。
 */
export function resolveConfigUrl(value: string, baseUrl?: string): string {
  const raw = value.trim();
  if (!raw || !baseUrl || !/^https?:\/\//i.test(baseUrl)) return raw;
  // 已带 scheme（http/https/ftp 等）：原样保留
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return raw;
  // 非路径形态：csp_ 类名、Serial/Demo 等特殊值不含 / 也不以 . 开头
  if (!raw.startsWith(".") && !raw.includes("/")) return raw;
  try {
    const resolved = new URL(raw, baseUrl);
    // pathname 的非 ASCII 会被百分号编码；解码回可读形态（请求时浏览器会自行再编码）
    let decodedPath = resolved.pathname;
    try {
      decodedPath = decodeURIComponent(decodedPath);
    } catch {
      /* 畸形编码序列保持原样 */
    }
    return `${resolved.origin}${decodedPath}${resolved.search}${resolved.hash}`;
  } catch {
    return raw;
  }
}

/**
 * 宽松 JSON 解析：先按标准 JSON 解析；失败时剥离注释、尾逗号与 JS 风格非法转义后重试。
 * TVBox 社区配置常为 JSON5 风格，供解析导入与 JSON 查看器共用。
 */
export function parseLooseJson<T = unknown>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return JSON.parse(loosenJson(text)) as T;
  }
}

/**
 * 从配置字段里解析出资源站 host（域名[:端口]）。只接受独立成串的 http(s) URL：
 * ext 里常见的 JS 片段（如 updatePlayerSource(...)）不算地址。纯函数，不抛异常。
 */
export function extractHost(value: string | undefined | null): string | null {
  const raw = (value ?? "").trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  try {
    return new URL(raw).host || null;
  } catch {
    return null;
  }
}

/**
 * 拆分 jar 地址为干净 URL、md5 与原始后缀。
 * TVBox 约定两种形态：`url;md5;<值>`（标记+值）与 `url;<32 位十六进制>`（直接值）；
 * 其它后缀原样保留在 suffix，保证输出时可逐字节回拼。纯函数。
 */
export function parseJarAddress(raw: string): {
  url: string;
  md5: string | null;
  suffix: string;
} {
  const text = (raw ?? "").trim();
  const cut = text.indexOf(";");
  if (cut < 0) return { url: text, md5: null, suffix: "" };
  const url = text.slice(0, cut).trim();
  const suffix = text.slice(cut);
  const parts = suffix.split(";").filter(Boolean);
  let md5: string | null = null;
  if (parts[0]?.toLowerCase() === "md5" && parts[1]) {
    md5 = parts[1];
  } else if (parts[0] && /^[0-9a-fA-F]{32}$/.test(parts[0])) {
    md5 = parts[0];
  }
  return { url, md5, suffix };
}

/** 把干净 URL 与 md5/原始后缀回拼成 TVBox 可识别的 jar 地址 */
export function formatJarAddress(url: string, md5: string | null, suffix?: string | null): string {
  if (suffix) return url + suffix;
  if (md5) return `${url};md5;${md5}`;
  return url;
}

/** 可选字符串字段：空串按未设置处理 */
function toOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * 解析 TVBox 单仓配置文本，提取 sites / lives / parses / spiders 为可导入条目。
 * 致命问题（非法 JSON / 无 sites 数组）抛 Error；
 * 单条问题（类型非法、空 api 等）跳过并记入 warnings。
 * 各类别内部按地址去重（只保留第一条）。
 * 社区配置常带注释、尾逗号与 JS 风格转义，用 parseLooseJson 宽松解析。
 * options.baseUrl：站点接口、直播地址、解析器地址与 spider 均支持相对路径，
 * 按配置源地址补全为绝对地址（TVBox 客户端同语义）；csp_ 类名等非路径形态原样保留。
 */
export function parseTvboxConfig(
  text: string,
  options: { baseUrl?: string } = {},
): ParseConfigResult {
  let raw: unknown;
  try {
    raw = parseLooseJson(text);
  } catch {
    throw new Error("响应不是合法 JSON，请确认地址指向 TVBox 配置文件");
  }
  const obj = raw as { sites?: unknown; lives?: unknown; parses?: unknown; spider?: unknown };
  if (!obj || !Array.isArray(obj.sites)) {
    throw new Error("配置中没有 sites 数组（多仓索引或非 TVBox 配置无法导入）");
  }

  const warnings: string[] = [];
  const seenApis = new Set<string>();
  const sites: ParsedSiteEntry[] = [];

  // 顶层 spider 全局 jar：拆出 md5/后缀并按配置源补全，供未自带 jar 的 Java 接口绑定
  const spiderText = typeof obj.spider === "string" ? obj.spider.trim() : "";
  const globalRaw = spiderText ? spiderText.split(",")[0]!.trim() : "";
  const globalSplit = globalRaw ? parseJarAddress(globalRaw) : null;
  const globalJarUrl = globalSplit
    ? resolveConfigUrl(globalSplit.url, options.baseUrl) || null
    : null;
  const globalJar =
    globalJarUrl && globalSplit
      ? { url: globalJarUrl, md5: globalSplit.md5, suffix: globalSplit.suffix }
      : null;

  obj.sites.forEach((entry, index) => {
    const s = entry as {
      name?: unknown;
      key?: unknown;
      type?: unknown;
      api?: unknown;
      ext?: unknown;
      jar?: unknown;
    };
    const label =
      typeof s.name === "string"
        ? s.name
        : typeof s.key === "string"
          ? s.key
          : `第 ${index + 1} 条`;

    if (!SITE_TYPES.includes(s.type as SiteType)) {
      warnings.push(`${label}：type 必须是 ${SITE_TYPES.join("/")}，已跳过`);
      return;
    }
    const type = s.type as SiteType;
    const rawApi = typeof s.api === "string" ? s.api.trim() : "";
    if (!rawApi) {
      warnings.push(`${label}：缺少 api 字段，已跳过`);
      return;
    }
    // 相对地址按配置源补全（csp_ 类名等非路径形态原样保留）
    const api = resolveConfigUrl(rawApi, options.baseUrl);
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
    const spiderType = type === 3 ? inferSpiderType(api) : null;
    // Java 接口绑定：自带 jar 优先（拆 md5/后缀），否则用顶层全局 jar；两者皆无 → 无效接口
    let jarBinding: ParsedSiteEntry["jarBinding"] = null;
    if (spiderType === "java") {
      const rawJar = typeof s.jar === "string" ? s.jar.trim() : "";
      if (rawJar) {
        const split = parseJarAddress(rawJar);
        const url = resolveConfigUrl(split.url, options.baseUrl) || null;
        if (url) jarBinding = { url, md5: split.md5, suffix: split.suffix, source: "site" };
      }
      if (!jarBinding && globalJar) {
        jarBinding = { ...globalJar, source: "global" };
      }
    }
    // 站点自有 jar：保留 ;md5;hash 后缀（区别于回退到全局 jar 的 jarUrl）
    let siteJar: string | null = null;
    const rawJar = typeof s.jar === "string" ? s.jar.trim() : "";
    if (rawJar) {
      const jarPath = rawJar.split(";")[0]!.trim();
      const suffix = rawJar.slice(jarPath.length);
      const resolved = resolveConfigUrl(jarPath, options.baseUrl);
      if (resolved) siteJar = resolved + suffix;
    }
    sites.push({
      name: label,
      type,
      api,
      // 爬虫源（type=3）的 host 由服务端读脚本内容补充；常规站点取 api 所在资源站
      host: type === 3 ? null : extractHost(api),
      ext: toOptionalString(s.ext),
      jar: siteJar,
      spiderType,
      jarUrl: jarBinding?.url ?? null,
      jarBinding,
    });
  });

  /* 直播条目：按 channels / url 分流——内置结构直接解析为组，外部订阅落成条目 */
  const lives: ParsedLiveEntry[] = [];
  const builtinLiveGroups: ParsedLiveGroup[] = [];
  const seenLiveUrls = new Set<string>();
  if (Array.isArray(obj.lives)) {
    obj.lives.forEach((entry, index) => {
      const kind = classifyLiveEntry(entry);
      if (kind === "builtin") {
        const parsed = parseLiveBuiltin([entry]);
        warnings.push(...parsed.warnings);
        for (const group of parsed.groups) {
          const existing = builtinLiveGroups.find(
            (g) => g.name === group.name && g.password === group.password,
          );
          if (!existing) {
            builtinLiveGroups.push(group);
            continue;
          }
          for (const ch of group.channels) {
            const target = existing.channels.find((c) => c.name === ch.name);
            if (!target) {
              existing.channels.push(ch);
              continue;
            }
            for (const line of ch.urls) {
              if (!target.urls.some((u) => serializeLiveLine(u) === serializeLiveLine(line))) {
                target.urls.push(line);
              }
            }
          }
        }
        return;
      }
      if (kind === "invalid") {
        warnings.push(`直播第 ${index + 1} 条：既无 channels 也无 url，已跳过`);
        return;
      }
      const l = entry as {
        name?: unknown;
        url?: unknown;
        type?: unknown;
        epg?: unknown;
        playerType?: unknown;
      };
      const label =
        typeof l.name === "string" && l.name.trim() ? l.name.trim() : `直播第 ${index + 1} 条`;
      const rawUrl = typeof l.url === "string" ? l.url.trim() : "";
      if (!rawUrl) {
        warnings.push(`${label}：直播条目缺少 url，已跳过`);
        return;
      }
      const url = resolveConfigUrl(rawUrl, options.baseUrl);
      if (seenLiveUrls.has(url)) {
        warnings.push(`${label}：直播地址重复，已跳过`);
        return;
      }
      seenLiveUrls.add(url);
      lives.push({
        name: label,
        url,
        ...(typeof l.type === "string" ? { type: l.type } : {}),
        ...(typeof l.epg === "string" && l.epg.trim() ? { epg: l.epg.trim() } : {}),
        ...(typeof l.playerType === "number" ? { playerType: l.playerType } : {}),
      });
    });
  }

  /* 解析器条目（票 21）：type 必须合法；url 允许非 URL（type 2 的 Serial/Demo 等特殊值） */
  const parses: ParsedParseEntry[] = [];
  const seenParseUrls = new Set<string>();
  if (Array.isArray(obj.parses)) {
    obj.parses.forEach((entry, index) => {
      const p = entry as { name?: unknown; type?: unknown; url?: unknown };
      const label =
        typeof p.name === "string" && p.name.trim() ? p.name.trim() : `解析器第 ${index + 1} 条`;
      if (!PARSE_TYPES.includes(p.type as ParseType)) {
        warnings.push(`${label}：解析器 type 必须是 ${PARSE_TYPES.join("/")}，已跳过`);
        return;
      }
      const rawUrl = typeof p.url === "string" ? p.url.trim() : "";
      if (!rawUrl) {
        warnings.push(`${label}：解析器缺少 url，已跳过`);
        return;
      }
      // type 2 的 Serial/Demo 等特殊值无路径形态，resolveConfigUrl 会原样保留
      const url = resolveConfigUrl(rawUrl, options.baseUrl);
      if (seenParseUrls.has(url)) {
        warnings.push(`${label}：解析器地址重复，已跳过`);
        return;
      }
      seenParseUrls.add(url);
      parses.push({ name: label, type: p.type as ParseType, url });
    });
  }

  /* Jar 包条目：汇总配置里所有 jar 来源——顶层 spider、各站点 jar、各直播 jar。
     名称取 URL 文件名；逗号拆多 jar；分号后缀拆出独立 md5、原始后缀留在 suffix 供回拼；
     相对路径按配置源补全；按完整地址（含后缀）去重（顶层优先）。 */
  const spiders: ParsedSpiderEntry[] = [];
  const seenSpiderUrls = new Set<string>();
  const baseUrl = options.baseUrl?.trim();

  function addSpiderJar(item: string, source: ParsedSpiderEntry["source"], detail?: string): void {
    const raw = item.trim();
    if (!raw) return;
    // 拆出干净地址、md5 与原始后缀；后缀仍参与去重与回拼，但不进 url
    const { url: rawPath, md5, suffix } = parseJarAddress(raw);
    let urlPart = rawPath;
    if (!/^https?:\/\//i.test(rawPath)) {
      // 相对路径一律按配置源补全（与客户端一致，含无扩展名的裸路径）
      if (baseUrl && /^https?:\/\//i.test(baseUrl)) {
        try {
          const resolved = new URL(rawPath, baseUrl);
          let decodedPath = resolved.pathname;
          try {
            decodedPath = decodeURIComponent(decodedPath);
          } catch {
            /* 畸形编码序列保持原样 */
          }
          urlPart = `${resolved.origin}${decodedPath}${resolved.search}${resolved.hash}`;
        } catch {
          urlPart = rawPath;
        }
      }
    }
    if (!/^https?:\/\//i.test(urlPart)) {
      warnings.push(
        `${detail ?? "spider"} 的 jar「${raw}」不是 http(s) URL 且无法按配置地址补全，已跳过`,
      );
      return;
    }
    const fullUrl = urlPart + suffix;
    if (seenSpiderUrls.has(fullUrl)) return; // 顶层/站点/直播重复只保留先出现的
    seenSpiderUrls.add(fullUrl);
    // 名称取 URL 路径末段文件名（不用 URL 构造器——pathname 会把非 ASCII 百分号编码）
    const file = urlPart.split("?")[0]!.split("/").filter(Boolean).pop();
    const name = file || "spider.jar";
    spiders.push({ name, url: urlPart, md5, suffix, source, detail });
  }

  // 1) 顶层 spider（可逗号分隔多个）
  if (typeof obj.spider === "string" && obj.spider.trim()) {
    obj.spider.split(",").forEach((seg) => addSpiderJar(seg, "spider"));
  }
  // 2) 各站点的 jar 字段（Java 源常用）
  if (Array.isArray(obj.sites)) {
    obj.sites.forEach((entry) => {
      const s = entry as { name?: unknown; key?: unknown; jar?: unknown };
      if (typeof s.jar === "string" && s.jar.trim()) {
        const label =
          typeof s.name === "string" ? s.name : typeof s.key === "string" ? s.key : "站点";
        s.jar.split(",").forEach((seg) => addSpiderJar(seg, "site", label));
      }
    });
  }
  // 3) 各直播的 jar 字段
  if (Array.isArray(obj.lives)) {
    obj.lives.forEach((entry) => {
      const l = entry as { name?: unknown; jar?: unknown };
      if (typeof l.jar === "string" && l.jar.trim()) {
        const label = typeof l.name === "string" && l.name.trim() ? l.name : "直播";
        l.jar.split(",").forEach((seg) => addSpiderJar(seg, "live", label));
      }
    });
  }

  return { sites, lives, builtinLiveGroups, parses, spiders, warnings };
}

/* ------------------------------------------------------------------ */
/* 直播源（播放线路 / 组密码 / TXT / M3U / 内置结构）                      */
/* ------------------------------------------------------------------ */

/** 播放线路：一条带可选名称的播放地址，TXT 中写作「地址$线路名」 */
export interface LiveLine {
  url: string;
  name?: string;
}

/** 单条播放线路的即时连通性探测结果（不落库） */
export interface LiveLineCheckResult {
  url: string;
  name?: string;
  ok: boolean;
  latencyMs: number;
  reason: string | null;
}

/** 直播频道。是否进入某方案由方案成员经直播订阅决定 */
export interface LiveChannel {
  id: number;
  name: string;
  urls: LiveLine[];
  /** 来源；null 表示存量数据未记录 */
  source: DataSource | null;
  /** 上架 / 下架状态 */
  listingStatus: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

/** 直播频道分组（含频道列表） */
export interface LiveGroup {
  id: number;
  name: string;
  password?: string;
  channels: LiveChannel[];
  /** 来源；null 表示存量数据未记录 */
  source: DataSource | null;
  /** 上架 / 下架状态 */
  listingStatus: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

/** 解析出的分组（未入库的中间形态） */
export interface ParsedLiveGroup {
  name: string;
  password?: string;
  channels: Array<{ name: string; urls: LiveLine[] }>;
}

export interface ParseLiveTxtResult {
  groups: ParsedLiveGroup[];
  warnings: string[];
}

/** 按最后一个下划线从 `组名_密码` 拆出组名与密码 */
export function splitGroupName(raw: string): { name: string; password?: string } {
  const i = raw.lastIndexOf("_");
  if (i > 0 && i < raw.length - 1) {
    return { name: raw.slice(0, i), password: raw.slice(i + 1) };
  }
  return { name: raw };
}

/** 组名与密码拼回 TXT 中的 `组名_密码` */
export function joinGroupName(name: string, password?: string): string {
  return password ? `${name}_${password}` : name;
}

/** 解析一条 TXT 地址片段；`$名称` 仅在后缀不含 `/` 与 `.` 时才视为线路名 */
export function parseLiveLine(raw: string): LiveLine | null {
  const value = raw.trim();
  const i = value.lastIndexOf("$");
  const namePart = i > 0 ? value.slice(i + 1) : "";
  const isName = namePart.length > 0 && !namePart.includes("/") && !namePart.includes(".");
  const urlPart = isName ? value.slice(0, i) : value;
  if (!/^https?:\/\//i.test(urlPart)) return null;
  const line: LiveLine = { url: urlPart.trim() };
  if (isName) line.name = namePart.trim();
  return line;
}

/** 线路序列化为 TXT 地址片段 */
export function serializeLiveLine(line: LiveLine): string {
  return line.name ? `${line.url}$${line.name}` : line.url;
}

/** 兼容旧数据：字符串数组与结构化线路混排时统一为 LiveLine[]（含拆 `$名称`） */
export function normalizeLiveLines(value: unknown): LiveLine[] {
  if (!Array.isArray(value)) return [];
  const out: LiveLine[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      const line = parseLiveLine(item);
      if (line) out.push(line);
      continue;
    }
    if (item && typeof item === "object") {
      const raw = item as { url?: unknown; name?: unknown };
      if (typeof raw.url === "string" && /^https?:\/\//i.test(raw.url.trim())) {
        const line: LiveLine = { url: raw.url.trim() };
        if (typeof raw.name === "string" && raw.name.trim()) line.name = raw.name.trim();
        out.push(line);
      }
    }
  }
  return out;
}

/**
 * 解析 TVBox 直播源 txt 格式：
 *   组名[#密码],#genre#
 *   频道名,地址1#地址2       （# 分隔多路；地址可带 $线路名）
 * - 同组内同名频道多行出现时合并线路；非法行记入 warnings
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
      const { name, password } = splitGroupName(genre[1]!.trim());
      current = groups.find((g) => g.name === name && g.password === password) ?? null;
      if (!current) {
        current = { name, ...(password ? { password } : {}), channels: [] };
        groups.push(current);
      }
      continue;
    }

    const channel = line.match(/^([^,#]+?)\s*,\s*(.+)$/);
    if (channel) {
      const name = channel[1]!.trim();
      const urls = channel[2]!
        .split("#")
        .map(parseLiveLine)
        .filter((u): u is LiveLine => u !== null);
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
          if (!existing.urls.some((e) => serializeLiveLine(e) === serializeLiveLine(u))) {
            existing.urls.push(u);
          }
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

/** 解析 M3U/M3U8：#EXTINF 的 group-title 分组、逗号后显示名、tvg-name 候补 */
export function parseLiveM3u(text: string): ParseLiveTxtResult {
  const warnings: string[] = [];
  const groups: ParsedLiveGroup[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const first = lines.find((l) => l.length > 0) ?? "";
  if (!/^#EXTM3U/i.test(first)) {
    return { groups, warnings: ["不是 M3U 文件（首行缺少 #EXTM3U）"] };
  }

  const attr = (line: string, key: string): string | undefined =>
    line.match(new RegExp(`${key}="([^"]*)"`, "i"))?.[1];
  let pending: { name: string; password?: string; channel: string } | null = null;

  for (const line of lines) {
    if (!line) continue;
    if (/^#EXTINF:/i.test(line)) {
      const comma = line.lastIndexOf(",");
      const display = comma >= 0 ? line.slice(comma + 1).trim() : "";
      const channel = display || attr(line, "tvg-name")?.trim() || "";
      if (!channel) {
        warnings.push(`EXTINF 缺少频道名：${line.slice(0, 40)}`);
        pending = null;
        continue;
      }
      const { name, password } = splitGroupName(attr(line, "group-title")?.trim() || "未分组");
      pending = { name, ...(password ? { password } : {}), channel };
      continue;
    }
    if (line.startsWith("#")) continue;
    if (!pending) {
      warnings.push(`地址前缺少 EXTINF：${line.slice(0, 40)}`);
      continue;
    }
    if (!/^https?:\/\//i.test(line)) {
      warnings.push(`无效地址已跳过：${line.slice(0, 40)}`);
      pending = null;
      continue;
    }
    const { name, password, channel } = pending;
    let group = groups.find((g) => g.name === name && g.password === password) ?? null;
    if (!group) {
      group = { name, ...(password ? { password } : {}), channels: [] };
      groups.push(group);
    }
    const existing = group.channels.find((ch) => ch.name === channel);
    if (existing) {
      if (!existing.urls.some((u) => u.url === line)) existing.urls.push({ url: line });
    } else {
      group.channels.push({ name: channel, urls: [{ url: line }] });
    }
    pending = null;
  }

  return { groups, warnings };
}

/** 自动识别 TXT / M3U 后解析 */
export function parseLiveFile(text: string): ParseLiveTxtResult {
  const first =
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? "";
  return /^#EXTM3U/i.test(first) ? parseLiveM3u(text) : parseLiveTxt(text);
}

/** 外部配置 lives 条目的格式分类 */
export type LiveEntryKind = "builtin" | "external" | "invalid";

export function classifyLiveEntry(entry: unknown): LiveEntryKind {
  if (!entry || typeof entry !== "object") return "invalid";
  const e = entry as { channels?: unknown; url?: unknown };
  if (Array.isArray(e.channels)) return "builtin";
  if (typeof e.url === "string" && e.url.trim()) return "external";
  return "invalid";
}

/** 解析内置 JSON lives 条目（{ group, channels } 数组） */
export function parseLiveBuiltin(entries: unknown[]): ParseLiveTxtResult {
  const warnings: string[] = [];
  const groups: ParsedLiveGroup[] = [];

  for (const entry of entries) {
    if (!entry || typeof entry !== "object") {
      warnings.push("忽略非对象的内置直播项");
      continue;
    }
    const e = entry as { group?: unknown; channels?: unknown };
    if (typeof e.group !== "string" || !e.group.trim() || !Array.isArray(e.channels)) {
      warnings.push("忽略缺少 group / channels 的内置直播项");
      continue;
    }
    const { name, password } = splitGroupName(e.group.trim());
    let group = groups.find((g) => g.name === name && g.password === password) ?? null;
    if (!group) {
      group = { name, ...(password ? { password } : {}), channels: [] };
      groups.push(group);
    }
    for (const rawCh of e.channels) {
      if (!rawCh || typeof rawCh !== "object") continue;
      const ch = rawCh as { name?: unknown; urls?: unknown };
      if (typeof ch.name !== "string" || !ch.name.trim()) continue;
      const urls = normalizeLiveLines(ch.urls);
      if (urls.length === 0) {
        warnings.push(`${ch.name.trim()}：无有效地址，已跳过`);
        continue;
      }
      const chName = ch.name.trim();
      const existing = group.channels.find((c) => c.name === chName);
      if (existing) {
        for (const u of urls) {
          if (!existing.urls.some((e2) => serializeLiveLine(e2) === serializeLiveLine(u))) {
            existing.urls.push(u);
          }
        }
      } else {
        group.channels.push({ name: chName, urls });
      }
    }
  }

  return { groups, warnings };
}

/** 序列化为 txt 格式（分组间空行分隔） */
export function serializeLiveTxt(groups: ParsedLiveGroup[]): string {
  return (
    groups
      .map(
        (g) =>
          `${joinGroupName(g.name, g.password)},#genre#\n` +
          g.channels
            .map((ch) => `${ch.name},${ch.urls.map(serializeLiveLine).join("#")}`)
            .join("\n"),
      )
      .join("\n\n") + (groups.length ? "\n" : "")
  );
}

/** 序列化为 M3U 格式（group-title 保留分组与密码，多线路各占一条 EXTINF） */
export function serializeLiveM3u(groups: ParsedLiveGroup[]): string {
  const lines = ["#EXTM3U"];
  for (const group of groups) {
    const groupTitle = joinGroupName(group.name, group.password);
    for (const channel of group.channels) {
      for (const line of channel.urls) {
        lines.push(`#EXTINF:-1 group-title="${groupTitle}",${channel.name}`);
        lines.push(line.url);
      }
    }
  }
  return lines.join("\n") + "\n";
}

/* ------------------------------------------------------------------ */
/* 直播订阅                                                            */
/* ------------------------------------------------------------------ */

/** 直播订阅成员：频道组及其在订阅中的展示顺序 */
export interface LiveSubscriptionGroup {
  id: number;
  name: string;
  password?: string;
  sortOrder: number;
}

/** 直播订阅：若干频道组的有序集合，对外提供 TXT 订阅地址 */
export interface LiveSubscription {
  id: number;
  name: string;
  slug: string;
  epg?: string;
  playerType?: number;
  groups: LiveSubscriptionGroup[];
}

/** slug 规则与方案一致，但订阅有独立地址命名空间，不沿用方案保留字 */
export const LIVE_SUBSCRIPTION_SLUG_PATTERN = /^[a-z0-9-]{1,32}$/;

export function validateLiveSubscriptionSlug(slug: string): string | null {
  if (!slug) return "slug 不能为空";
  if (!LIVE_SUBSCRIPTION_SLUG_PATTERN.test(slug)) {
    return "slug 只能包含小写字母、数字和连字符（1~32 位）";
  }
  return null;
}

/** 外部直播源的格式分类：按最近一次抓取的快照自动识别 */
export const EXTERNAL_LIVE_CATEGORIES = ["txt", "m3u"] as const;
export type ExternalLiveCategory = (typeof EXTERNAL_LIVE_CATEGORIES)[number];
export const EXTERNAL_LIVE_CATEGORY_LABELS: Record<ExternalLiveCategory, string> = {
  txt: "TXT",
  m3u: "M3U",
};

/** 按订阅原文识别格式：首行 #EXTM3U 为 m3u，否则 txt */
export function detectExternalLiveCategory(text: string): ExternalLiveCategory {
  const first =
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? "";
  return /^#EXTM3U/i.test(first) ? "m3u" : "txt";
}

/** 外部直播源：外部订阅条目落成的一等实体，查看与解析只读最近快照 */
export interface ExternalLiveSource {
  id: number;
  name: string;
  type?: string;
  url: string;
  epg?: string;
  playerType?: number;
  /** 按最近快照自动识别的格式；无快照时为 undefined */
  category?: ExternalLiveCategory;
  hasSnapshot: boolean;
  via?: string;
  fetchedAt?: string;
  /** 显式连通性检测写入的健康状态 */
  healthStatus: HealthStatus;
  /** 最近一次连通性检测结果；从未检测时为 null */
  lastCheck: LastCheckInfo | null;
  /** 来源；null 表示存量数据未记录。外部直播源只记来源，不设上架 / 下架 */
  source: DataSource | null;
  createdAt: string;
  updatedAt: string;
}

/** 外部直播源连通性探测结果：即时返回，同时写入健康状态；不解析内容、不改写快照 */
export interface ExternalLiveSourceCheckResult {
  ok: boolean;
  latencyMs: number;
  reason: string | null;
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

/** 解析器实体（API 传输形态）。是否进某方案的 parses 由方案成员关系决定 */
export interface Parse {
  id: number;
  name: string;
  type: ParseType;
  /** type 2 可为 Serial/Demo 等特殊值，其余通常为 http(s) URL */
  url: string;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ */
/* 配置方案（票 13）                                                    */
/* ------------------------------------------------------------------ */

/** 配置方案实体 */
export interface Profile {
  id: number;
  name: string;
  /** 输出地址命名：默认方案固定 default；自定义方案 /api/config/p/{slug}.json */
  slug: string;
  wallpaperId: number | null;
  spiderId: number | null;
}

/** 方案成员上的展示/播放覆盖（字段为 null/省略 = 继承默认值） */
export interface SiteMemberOverride {
  siteId: number;
  /** 是否参与全局搜索（默认 1） */
  searchable?: 0 | 1 | null;
  /** 是否支持快速搜索（默认 1） */
  quickSearch?: 0 | 1 | null;
  /** 是否支持分类筛选（默认 1） */
  filterable?: 0 | 1 | null;
  /** 是否在多站点列表中隐藏（默认 0） */
  hide?: 0 | 1 | null;
  /** 分类白名单及重排序；null/省略 = 不限制 */
  categories?: string[] | null;
  /** 展示风格偏好；null/省略 = 不设置 */
  style?: string | null;
  playerType?: number | null;
  playerUrl?: string | null;
  clickSelector?: string | null;
}

/** 方案直播成员的三种类型：频道组 / 外部直播源 / 直播订阅 */
export type ProfileLiveMemberKind = "group" | "external" | "subscription";

/** 方案直播成员：kind 区分类型，id 引用对应实体；form 仅对订阅有意义 */
export interface ProfileLiveMember {
  kind: ProfileLiveMemberKind;
  id: number;
  /** 订阅的输出形式：内置展开或外链地址；其余类型忽略，缺省为 external */
  form?: "builtin" | "external";
}

/** 方案成员集合（读/写都以此形状传输） */
export interface ProfileMembers {
  /** 成员站点 id；数组顺序即输出配置中的展示顺序（越小越靠前），写入时整体替换 */
  siteIds: number[];
  parseIds: number[];
  /** 统一直播成员列表；数组顺序即 lives 与 live.txt 的输出顺序 */
  liveMembers: ProfileLiveMember[];
  /** 站点展示/播放覆盖（仅列出的站点有覆盖；写入时整体替换） */
  siteOverrides?: SiteMemberOverride[];
}

/* ------------------------------------------------------------------ */
/* 方案 slug 规则（票 14）                                              */
/* ------------------------------------------------------------------ */

/** slug 规则：小写字母/数字/连字符，1~32 位 */
export const PROFILE_SLUG_PATTERN = /^[a-z0-9-]{1,32}$/;

/**
 * 保留字（不可用作自定义方案 slug）：
 * - repo/live：默认方案输出地址的一部分，避免混淆
 * - default：默认方案的 slug，且与成员端点 /api/profiles/default/members 冲突
 */
export const RESERVED_PROFILE_SLUGS = ["repo", "live", "default"];

/**
 * 校验自定义方案 slug。合法返回 null，非法返回中文错误信息
 * （服务端 400 与方案编辑器 UI 共用同一规则）。
 */
export function validateProfileSlug(slug: string): string | null {
  if (!slug) return "slug 不能为空";
  if (!PROFILE_SLUG_PATTERN.test(slug)) {
    return "slug 只能包含小写字母、数字和连字符（1~32 位）";
  }
  if (RESERVED_PROFILE_SLUGS.includes(slug)) {
    return `slug "${slug}" 是保留字，不可使用`;
  }
  return null;
}

/** 新建方案入参 */
export interface CreateProfileInput {
  name: string;
  slug: string;
}

/* ------------------------------------------------------------------ */
/* 设置项池（票 16）                                                    */
/* ------------------------------------------------------------------ */

/** 引用某个池条目的方案（删除前提示用） */
export interface PoolReference {
  id: number;
  name: string;
}

/** flags 池条目：方案按 value 多选，value 全局唯一 */
export interface FlagPoolItem {
  id: number;
  value: string;
  profiles: PoolReference[];
}

/** 壁纸池条目：方案单选 */
export interface WallpaperPoolItem {
  id: number;
  name: string;
  url: string;
  profiles: PoolReference[];
}

/** Jar 包池条目：方案单选；url 为干净地址，md5 独立拆出 */
export interface SpiderJarPoolItem {
  id: number;
  name: string;
  url: string;
  md5: string | null;
  /** 绑定该 Jar 包的 Java 站点接口数 */
  interfaceCount: number;
  /** 显式检测写入的健康状态 */
  healthStatus: HealthStatus;
  /** 最近一次检测结果；从未检测时为 null */
  lastCheck: LastCheckInfo | null;
  profiles: PoolReference[];
}

/** 爬虫包地址探测结果：即时返回，同时写入健康状态 */
export interface SpiderJarCheckResult {
  ok: boolean;
  latencyMs: number;
  reason: string | null;
}

/** 三个设置项池的完整视图（GET /api/settings-pools） */
export interface SettingsPoolsResponse {
  flags: FlagPoolItem[];
  wallpapers: WallpaperPoolItem[];
  spiderJars: SpiderJarPoolItem[];
}

/** Jar 包绑定的 Java 站点接口（组合方案选包后展开勾选加入成员） */
export interface JarBoundInterface {
  id: number;
  name: string;
  url: string;
  siteId: number | null;
  siteName: string | null;
  spiderType: SpiderType | null;
  listingStatus: ListingStatus;
}

export interface JarInterfacesResponse {
  items: JarBoundInterface[];
}
