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
