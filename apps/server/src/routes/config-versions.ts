import { Hono } from "hono";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { buildRepoConfig, planRollback, type SiteType } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { configVersions, sites } from "../db/schema.js";

/**
 * 配置版本管理路由（挂载在 /api/config-versions/*，受登录保护——
 * 公开白名单只有精确的 /api/config/repo.json）。
 * 语义为动态服务模式：repo.json 始终实时生成；版本是存档；
 * 回滚 = 恢复快照时刻的站点启停集合（回滚前自动快照当前状态）。
 */
export function registerConfigVersionRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  /** 读取当前启用站点并生成配置（供快照与回滚前的自动存档共用） */
  async function buildCurrentConfig() {
    const rows = await db
      .select()
      .from(sites)
      .where(eq(sites.enabled, true))
      .orderBy(asc(sites.id));
    const enabledIds = rows.map((r) => r.id);
    const config = buildRepoConfig({
      sites: rows.map((r) => ({
        id: r.id,
        name: r.name,
        type: r.type as SiteType,
        url: r.url,
      })),
    });
    return { config, enabledIds };
  }

  async function insertSnapshot(configJson: string, enabledIds: number[]) {
    const [row] = await db
      .insert(configVersions)
      .values({
        configJson,
        enabledSiteIds: JSON.stringify(enabledIds),
      })
      .returning();
    return row!;
  }

  // 生成版本：把当前配置存为快照
  router.post("/generate", async (c) => {
    const { config, enabledIds } = await buildCurrentConfig();
    const row = await insertSnapshot(JSON.stringify(config), enabledIds);
    return c.json({
      id: row!.id,
      createdAt: row!.createdAt.toISOString(),
      siteCount: enabledIds.length,
    });
  });

  // 版本列表（元信息，倒序）
  router.get("/", async (c) => {
    const rows = await db
      .select()
      .from(configVersions)
      .orderBy(desc(configVersions.id))
      .limit(100);
    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        siteCount: (JSON.parse(r.enabledSiteIds) as number[]).length,
      })),
    });
  });

  // 单个版本内容（含完整配置 JSON）
  router.get("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的版本 id" }, 400);
    }
    const [row] = await db.select().from(configVersions).where(eq(configVersions.id, id));
    if (!row) return c.json({ error: "版本不存在" }, 404);
    return c.json({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      siteCount: (JSON.parse(row.enabledSiteIds) as number[]).length,
      config: JSON.parse(row.configJson),
    });
  });

  // 回滚：先把当前状态自动存为新快照（可撤销回滚），再恢复启停集合
  router.post("/:id/rollback", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的版本 id" }, 400);
    }
    const [version] = await db.select().from(configVersions).where(eq(configVersions.id, id));
    if (!version) return c.json({ error: "版本不存在" }, 404);

    const targetIds = JSON.parse(version.enabledSiteIds) as number[];
    const current = await db.select().from(sites);
    const plan = planRollback(
      current.map((s) => ({ id: s.id, enabled: s.enabled })),
      targetIds,
    );

    // 回滚前自动快照当前状态
    const { config, enabledIds } = await buildCurrentConfig();
    const autoSnapshot = await insertSnapshot(JSON.stringify(config), enabledIds);

    // 应用启停恢复
    if (plan.enableIds.length) {
      await db
        .update(sites)
        .set({ enabled: true, updatedAt: new Date() })
        .where(inArray(sites.id, plan.enableIds));
    }
    if (plan.disableIds.length) {
      await db
        .update(sites)
        .set({ enabled: false, updatedAt: new Date() })
        .where(inArray(sites.id, plan.disableIds));
    }

    return c.json({
      autoSnapshotId: autoSnapshot.id,
      enabled: plan.enableIds.length,
      disabled: plan.disableIds.length,
      missingIds: plan.missingIds,
    });
  });

  app.route("/api/config-versions", router);
}
