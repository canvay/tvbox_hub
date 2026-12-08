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
