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
