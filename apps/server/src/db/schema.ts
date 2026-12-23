import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

/**
 * 「来源」三列（#184）：区分管理员手动添加与从哪个外部源解析导入。
 * 存量数据三列全部为 null（界面显示「—」，不得显示成手动添加）。
 */
function sourceColumns() {
  return {
    /** manual = 管理员手动添加；import = 从外部源解析导入；null = 存量未记录 */
    sourceType: text("source_type"),
    /** 导入来源的外部源标识：external-config:<id> 或 external-live-source:<id>；手动添加为 null */
    sourceRef: text("source_ref"),
    /** 外部源展示名在导入或修改当时的快照；手动添加为 null */
    sourceName: text("source_name"),
  };
}

/** 上架 / 下架状态（listed / unlisted）：只用于站点、站点接口、频道、频道组，新建默认下架 */
function listingStatusColumn() {
  return text("listing_status").notNull().default("unlisted");
}

/**
 * 真实站点（互联网影视资源站）：以 host 为唯一身份；name 为展示名，允许重复。
 * 一个真实站点可下挂多个站点接口（sites 表）。
 */
export const resourceSites = sqliteTable(
  "resource_sites",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** 资源站身份：域名[:端口]（小写） */
    host: text("host").notNull().unique(),
    /** TVBox 站点列表展示名，允许重复 */
    name: text("name").notNull(),
    /** 检测时抓取到的站点图标地址（http(s) URL）；null 表示未抓到 */
    iconUrl: text("icon_url"),
    /** 代表该站点的默认接口；未设置时取创建最早的接口，删除该接口时置空 */
    defaultInterfaceId: integer("default_interface_id").references(
      (): AnySQLiteColumn => sites.id,
      {
        onDelete: "set null",
      },
    ),
    remark: text("remark"),
    /** 站点健康状态：unknown | ok | failed（检测只探 host 连通性） */
    healthStatus: text("health_status").notNull().default("unknown"),
    ...sourceColumns(),
    listingStatus: listingStatusColumn(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("resource_sites_listing_status_idx").on(t.listingStatus)],
);

export type ResourceSiteRow = typeof resourceSites.$inferSelect;
export type NewResourceSiteRow = typeof resourceSites.$inferInsert;

/**
 * 站点接口表（源池）：一条具体接入。是否进入某个方案的配置由方案成员关系决定。
 * 通过 siteId 关联到真实站点；host 仅作解析出的资源站地址，身份以所属站点为准。
 */
export const sites = sqliteTable(
  "sites",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    /** TVBox 站点接入类型 0/1/3/4（见 shared SITE_TYPES） */
    type: integer("type").notNull(),
    url: text("url").notNull(),
    /** 所属真实站点；null 表示未关联。删除站点时仅解除关联，不删除接口 */
    siteId: integer("site_id").references((): AnySQLiteColumn => resourceSites.id, {
      onDelete: "set null",
    }),
    remark: text("remark"),
    /** 扩展参数（透传给爬虫/解析接口；JSON 字符串或地址） */
    ext: text("ext"),
    /** Java 站点接口绑定的 Jar 包；删除包时解除绑定 */
    jarId: integer("jar_id").references((): AnySQLiteColumn => spiderJars.id, {
      onDelete: "set null",
    }),
    /** type=3 爬虫源的引擎分类：js / python / java / http / unknown；非爬虫源为 null */
    spiderType: text("spider_type"),
    /** js 爬虫源从规则脚本解析出的资源站地址（域名或 URL，null 表示未解析） */
    host: text("host"),
    ...sourceColumns(),
    listingStatus: listingStatusColumn(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("sites_listing_status_idx").on(t.listingStatus)],
);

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
    .references(() => resourceSites.id, { onDelete: "cascade" }),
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

/** 直播频道分组（直播源的展示容器，频道以多对多方式加入组） */
export const liveGroups = sqliteTable(
  "live_groups",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    password: text("password"),
    ...sourceColumns(),
    listingStatus: listingStatusColumn(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("live_groups_listing_status_idx").on(t.listingStatus)],
);

export type LiveGroupRow = typeof liveGroups.$inferSelect;
export type NewLiveGroupRow = typeof liveGroups.$inferInsert;

/** 直播频道：urls 存 JSON 数组（带可选名称的播放线路）；频道名全局唯一 */
export const liveChannels = sqliteTable(
  "live_channels",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull().unique(),
    urls: text("urls").notNull(), // JSON 数组字符串
    ...sourceColumns(),
    listingStatus: listingStatusColumn(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("live_channels_listing_status_idx").on(t.listingStatus)],
);

export type LiveChannelRow = typeof liveChannels.$inferSelect;
export type NewLiveChannelRow = typeof liveChannels.$inferInsert;

/** 频道↔频道组：多对多归属关联（删组只删关联、不删频道） */
export const liveChannelGroups = sqliteTable(
  "live_channel_groups",
  {
    channelId: integer("channel_id")
      .notNull()
      .references(() => liveChannels.id, { onDelete: "cascade" }),
    groupId: integer("group_id")
      .notNull()
      .references(() => liveGroups.id, { onDelete: "cascade" }),
    /** 该频道在组内的展示顺序（升序） */
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.groupId] })],
);

/** 直播订阅：若干频道组的有序集合，slug 对外提供 TXT 订阅地址 */
export const liveSubscriptions = sqliteTable("live_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  epg: text("epg"),
  playerType: integer("player_type"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type LiveSubscriptionRow = typeof liveSubscriptions.$inferSelect;

/** 直播订阅 ↔ 频道组（组合键，带展示顺序） */
export const liveSubscriptionGroups = sqliteTable(
  "live_subscription_groups",
  {
    subscriptionId: integer("subscription_id")
      .notNull()
      .references(() => liveSubscriptions.id, { onDelete: "cascade" }),
    groupId: integer("group_id")
      .notNull()
      .references(() => liveGroups.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.subscriptionId, t.groupId] })],
);

/** 外部直播源：外部订阅条目落成的一等实体，url 唯一；查看只读最近快照 */
export const externalLiveSources = sqliteTable("external_live_sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: text("type"),
  url: text("url").notNull().unique(),
  epg: text("epg"),
  playerType: integer("player_type"),
  /** 按最近快照自动识别的格式：txt / m3u；无快照时为 null */
  category: text("category"),
  /** 最近一次抓取的 TXT/M3U 原文；查看与解析只读它，不联网 */
  lastContent: text("last_content"),
  lastFetchVia: text("last_fetch_via"),
  lastFetchedAt: integer("last_fetched_at", { mode: "timestamp_ms" }),
  /** 外部直播源健康状态：unknown | ok | failed，显式连通性检测写入 */
  healthStatus: text("health_status").notNull().default("unknown"),
  /** 最近一次连通性检测：延迟、失败原因、检测时间；未检测时均为 null */
  lastCheckLatencyMs: integer("last_check_latency_ms"),
  lastCheckReason: text("last_check_reason"),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
  /** 外部直播源只记录来源，不设上架 / 下架 */
  ...sourceColumns(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type ExternalLiveSourceRow = typeof externalLiveSources.$inferSelect;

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

/**
 * Jar 包池：方案单选（TVBox spider 字段单值）。
 * url 存干净地址，md5 与原始分号后缀从地址拆出；输出时回拼后缀。
 */
export const spiderJars = sqliteTable("spider_jars", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  /** 从地址后缀拆出的 md5；无有效值时为 null */
  md5: text("md5"),
  /** 原始分号后缀（含 hash），输出时逐字节回拼 */
  urlSuffix: text("url_suffix"),
  /** 爬虫包地址健康状态：unknown | ok | failed，显式检测写入 */
  healthStatus: text("health_status").notNull().default("unknown"),
  /** 最近一次检测：延迟、失败原因、检测时间；未检测时均为 null */
  lastCheckLatencyMs: integer("last_check_latency_ms"),
  lastCheckReason: text("last_check_reason"),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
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
    /** 方案级网页嗅探点击选择器覆盖；null = 继承默认 */
    clickSelector: text("click_selector"),
    /** 方案级展示开关覆盖（0/1）；null = 继承默认（1） */
    searchable: integer("searchable"),
    quickSearch: integer("quick_search"),
    filterable: integer("filterable"),
    /** 方案级隐藏开关覆盖（0/1）；null = 继承默认（0） */
    hide: integer("hide"),
    /** 方案级分类白名单覆盖（JSON 数组字符串）；null = 不限制 */
    categories: text("categories"),
    /** 方案级展示风格覆盖；null = 不设置 */
    style: text("style"),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.siteId] })],
);

/**
 * 方案↔直播成员（统一关系）：kind 区分频道组 / 外部直播源 / 直播订阅，
 * refId 指向对应实体；form 仅订阅有意义（builtin / external），其余类型为 null。
 * 受 SQLite 单列多表外键限制，级联清理由迁移中的触发器按 kind 实现。
 */
export const profileLiveMembers = sqliteTable(
  "profile_live_members",
  {
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    refId: integer("ref_id").notNull(),
    form: text("form"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.kind, t.refId] })],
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
