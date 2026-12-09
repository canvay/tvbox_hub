import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * 影视源站点表：配置输出的基本单元。
 * 停用的站点保留数据，仅不进入配置输出。
 */
export const sites = sqliteTable("sites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** TVBox 站点接入类型 0/1/3/4（见 shared SITE_TYPES） */
  type: integer("type").notNull(),
  url: text("url").notNull(),
  /** 官网/门户地址（可选，供核验来源；null 表示未验证） */
  portalUrl: text("portal_url"),
  remark: text("remark"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  /** unknown | ok | failed（票 05 测活写入） */
  healthStatus: text("health_status").notNull().default("unknown"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type SiteRow = typeof sites.$inferSelect;
export type NewSiteRow = typeof sites.$inferInsert;

/**
 * 测活记录表：每次探测一行，保留历史用于判断偶发抖动还是彻底失效。
 * 站点删除时级联清理（保留数据的意义随站点消失）。
 */
export const healthChecks = sqliteTable("health_checks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  siteId: integer("site_id")
    .notNull()
    .references(() => sites.id, { onDelete: "cascade" }),
  ok: integer("ok", { mode: "boolean" }).notNull(),
  latencyMs: integer("latency_ms"),
  /** 失败原因（ok=false 时记录；如"超时(8s)"、"JSON 结构不符合 maccms"） */
  reason: text("reason"),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type HealthCheckRow = typeof healthChecks.$inferSelect;
export type NewHealthCheckRow = typeof healthChecks.$inferInsert;

/**
 * 配置版本快照表（动态服务模式）：config_json 是生成时刻的完整配置存档，
 * enabled_site_ids（JSON 数组）用于回滚时恢复站点启停集合。
 * 回滚不改动本表的历史行——每次回滚前会把当前状态另存为新快照。
 */
export const configVersions = sqliteTable("config_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  configJson: text("config_json").notNull(),
  enabledSiteIds: text("enabled_site_ids").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type ConfigVersionRow = typeof configVersions.$inferSelect;
export type NewConfigVersionRow = typeof configVersions.$inferInsert;

/** 直播频道分组：启用状态控制整组是否进入 live.txt 输出 */
export const liveGroups = sqliteTable("live_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type LiveGroupRow = typeof liveGroups.$inferSelect;
export type NewLiveGroupRow = typeof liveGroups.$inferInsert;

/** 直播频道：urls 存 JSON 数组（多路容错地址），启用状态控制是否输出 */
export const liveChannels = sqliteTable("live_channels", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  groupId: integer("group_id")
    .notNull()
    .references(() => liveGroups.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  urls: text("urls").notNull(), // JSON 数组字符串
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type LiveChannelRow = typeof liveChannels.$inferSelect;
export type NewLiveChannelRow = typeof liveChannels.$inferInsert;

/** 解析器表：启用的进入 repo.json 的 parses 输出 */
export const parses = sqliteTable("parses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: integer("type").notNull(), // 0-4（见 shared PARSE_TYPES）
  url: text("url").notNull(), // type 2 可为 Serial/Demo 等特殊值
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type ParseRow = typeof parses.$inferSelect;
export type NewParseRow = typeof parses.$inferInsert;
