import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * 影视源站点表（源池）：是否进入某个方案的配置由方案成员关系决定，
 * 站点自身不再有启用状态。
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
  /** 文本标签（JSON 数组字符串，可多个；空数组 = 无标签） */
  tags: text("tags").notNull().default("[]"),
  /** 扩展参数（透传给爬虫/解析接口；JSON 字符串或地址） */
  ext: text("ext"),
  /** 站点级 jar 包地址（Java 爬虫源可带 ;md5;hash 后缀） */
  jar: text("jar"),
  /** 是否参与全局搜索（0/1，默认 1） */
  searchable: integer("searchable").notNull().default(1),
  /** 是否支持快速搜索（0/1，默认 1） */
  quickSearch: integer("quick_search").notNull().default(1),
  /** 是否支持分类筛选（0/1，默认 1） */
  filterable: integer("filterable").notNull().default(1),
  /** 是否在多站点选择列表中隐藏（0/1，默认 0） */
  hide: integer("hide").notNull().default(0),
  /** 分类白名单及重排序（JSON 数组字符串；空数组 = 不限制） */
  categories: text("categories").notNull().default("[]"),
  /** 前端展示风格偏好 */
  style: text("style"),
  /** type=3 爬虫源的引擎分类：js / python / java / http / unknown；非爬虫源为 null */
  spiderType: text("spider_type"),
  /** js 爬虫源从规则脚本解析出的资源站地址（域名或 URL，null 表示未解析） */
  host: text("host"),
  /** unknown | ok | failed（票 05 检测写入） */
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
 * 检测记录表：每次探测一行，保留历史用于判断偶发抖动还是彻底失效。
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
 * 配置版本快照表（仅默认方案）：config_json 是生成时刻的完整配置存档，
 * enabled_site_ids（JSON 数组，语义为"默认方案成员站点 id 集合"）用于回滚。
 * 上限 10 个版本，超出自动裁剪最旧的（票 17）。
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

/** 直播频道分组（直播源的展示容器，输出由频道级成员关系派生） */
export const liveGroups = sqliteTable("live_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type LiveGroupRow = typeof liveGroups.$inferSelect;
export type NewLiveGroupRow = typeof liveGroups.$inferInsert;

/** 直播频道：urls 存 JSON 数组（多路容错地址） */
export const liveChannels = sqliteTable("live_channels", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  groupId: integer("group_id")
    .notNull()
    .references(() => liveGroups.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  urls: text("urls").notNull(), // JSON 数组字符串
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type LiveChannelRow = typeof liveChannels.$inferSelect;
export type NewLiveChannelRow = typeof liveChannels.$inferInsert;

/** 解析器表（源池）：是否进入某个方案的 parses 由方案成员关系决定 */
export const parses = sqliteTable("parses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: integer("type").notNull(), // 0-4（见 shared PARSE_TYPES）
  url: text("url").notNull(), // type 2 可为 Serial/Demo 等特殊值
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type ParseRow = typeof parses.$inferSelect;
export type NewParseRow = typeof parses.$inferInsert;

/**
 * 管理员凭据（单例表，固定 id=1）：账号密码从环境变量迁移到数据库，
 * 由设置页维护。密码存加盐 scrypt 哈希，绝不存明文；version 变更即踢掉全部会话。
 */
export const adminCredentials = sqliteTable("admin_credentials", {
  id: integer("id").primaryKey(),
  username: text("username").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** 密码是否仍为默认值 admin123（只改用户名不清除） */
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(true),
  /** 账密变更时 +1，会话 payload 携带此版本号，不一致即失效 */
  version: integer("version").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type AdminCredentialRow = typeof adminCredentials.$inferSelect;

/* ------------------------------------------------------------------ */
/* 多方案（票 13）                                                      */
/* ------------------------------------------------------------------ */

/**
 * 配置方案：slug 唯一命名输出地址（默认方案 slug='default'，
 * URL 固定为 /api/config/repo.json + /api/config/live.txt）。
 * wallpaper/spider 单选引用设置项池，可空 = 不设置。
 */
export const profiles = sqliteTable("profiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  wallpaperId: integer("wallpaper_id").references(() => wallpapers.id, {
    onDelete: "set null",
  }),
  spiderId: integer("spider_id").references(() => spiderJars.id, {
    onDelete: "set null",
  }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type ProfileRow = typeof profiles.$inferSelect;
export type NewProfileRow = typeof profiles.$inferInsert;

/** flags 池：方案按需多选 */
export const flagItems = sqliteTable("flag_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  value: text("value").notNull().unique(),
});

export type FlagItemRow = typeof flagItems.$inferSelect;
export type NewFlagItemRow = typeof flagItems.$inferInsert;

/** wallpapers 池：方案单选 */
export const wallpapers = sqliteTable("wallpapers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  url: text("url").notNull(),
});

export type WallpaperRow = typeof wallpapers.$inferSelect;
export type NewWallpaperRow = typeof wallpapers.$inferInsert;

/** spider_jars 池：方案单选（TVBox spider 字段单值） */
export const spiderJars = sqliteTable("spider_jars", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  url: text("url").notNull(),
});

export type SpiderJarRow = typeof spiderJars.$inferSelect;
export type NewSpiderJarRow = typeof spiderJars.$inferInsert;

/**
 * 外部配置源（票 19）：保存的 TVBox 配置地址收藏夹，仅作导入源管理，
 * 不参与方案输出。最近检测只记录最新一次（地址级）：
 * 成功记解析出的站点数，失败记原因摘要，耗时记抓取到解析完成的毫秒数；站点级结果不落库。
 */
export const externalConfigs = sqliteTable("external_configs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  remark: text("remark"),
  /** unknown | ok | fail（地址级检测：地址可达且能解析出站点） */
  lastCheckStatus: text("last_check_status").notNull().default("unknown"),
  lastCheckSiteCount: integer("last_check_site_count"),
  lastCheckReason: text("last_check_reason"),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
  /** 最近一次检测的响应耗时（毫秒，抓取到解析完成；失败路径也记） */
  lastCheckLatencyMs: integer("last_check_latency_ms"),
  /** 最近一次拉取的配置原文（JSON 文本；null = 从未拉取） */
  lastConfigJson: text("last_config_json"),
  /** 最近一次拉取的来源（直连 / 镜像名） */
  lastFetchVia: text("last_fetch_via"),
  /** 最近一次拉取时间 */
  lastFetchedAt: integer("last_fetched_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type ExternalConfigRow = typeof externalConfigs.$inferSelect;
export type NewExternalConfigRow = typeof externalConfigs.$inferInsert;

/** 方案↔站点成员关系（组合键，两侧级联删除） */
export const profileSites = sqliteTable(
  "profile_sites",
  {
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    siteId: integer("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** 成员站点在方案中的展示顺序（越小越靠前）；保存成员时按传入数组下标重写 */
    sortOrder: integer("sort_order").notNull().default(0),
    /** 方案级播放内核覆盖（0/1/2/10/-1）；null = 继承站点默认 */
    playerType: integer("player_type"),
    /** 方案级自定义解析地址覆盖；null = 继承站点默认 */
    playerUrl: text("player_url"),
    /** 方案级网页嗅探点击选择器覆盖；null = 继承站点默认 */
    clickSelector: text("click_selector"),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.siteId] })],
);

/** 方案↔直播频道成员关系（分组由频道成员派生） */
export const profileLiveChannels = sqliteTable(
  "profile_live_channels",
  {
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    channelId: integer("channel_id")
      .notNull()
      .references(() => liveChannels.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.channelId] })],
);

/** 方案↔解析器成员关系 */
export const profileParses = sqliteTable(
  "profile_parses",
  {
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    parseId: integer("parse_id")
      .notNull()
      .references(() => parses.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.parseId] })],
);

/** 方案↔flags 多选关系 */
export const profileFlags = sqliteTable(
  "profile_flags",
  {
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    flagItemId: integer("flag_item_id")
      .notNull()
      .references(() => flagItems.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.flagItemId] })],
);
