import { Hono } from "hono";
import { desc, eq, inArray } from "drizzle-orm";
import { buildRepoConfig, planRollback, type SiteType } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { configVersions, sites } from "../db/schema.js";
import { getDefaultMembers, getDefaultProfile, setDefaultMembers } from "../profiles/membership.js";
import { loadJarAddresses } from "../profiles/jar-address.js";

/** 版本上限（票 17）：只保留最近 10 个，最旧的自动挤出 */
export const VERSION_LIMIT = 10;

/**
 * 配置版本管理路由（挂载在 /api/config-versions/*，受登录保护）。
 * 版本仅作用于默认方案：快照 = 默认方案成员站点集合 + 生成的配置存档；
 * 回滚 = 把默认方案成员集合恢复到快照时刻（回滚前自动快照当前状态）。
 */
export function registerConfigVersionRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  /** 读取默认方案成员站点并生成配置（供快照与回滚前的自动存档共用） */
  async function buildCurrentSnapshot() {
    const members = await getDefaultMembers(db);
    const defaultProfile = await getDefaultProfile(db);
    const topSpiderId = defaultProfile.spiderId;
    // 按方案中的自定义顺序输出，与动态配置保持一致（缺失的站点跳过）
    const allSiteRows = members.siteIds.length
      ? await db.select().from(sites).where(inArray(sites.id, members.siteIds))
      : [];
    const siteById = new Map(allSiteRows.map((r) => [r.id, r] as const));
    const siteRows = members.siteIds.flatMap((id) => {
      const row = siteById.get(id);
      return row ? [row] : [];
    });
    const overrideById = new Map(
      (members.siteOverrides ?? []).map((o) => [o.siteId, o] as const),
    );
    const jarAddresses = await loadJarAddresses(
      db,
      siteRows.map((r) => r.jarId ?? null),
    );
    const config = buildRepoConfig({
      sites: siteRows.map((r) => {
        const o = overrideById.get(r.id);
        return {
          id: r.id,
          name: r.name,
          type: r.type as SiteType,
          url: r.url,
          ext: r.ext,
          // Java 接口绑定的 Jar 与默认方案顶层 spider 同包时省略接口 jar（顶层已覆盖）
          jar: r.jarId && r.jarId !== topSpiderId ? (jarAddresses.get(r.jarId) ?? null) : null,
          categories: o?.categories ?? undefined,
          style: o?.style ?? undefined,
          searchable: o?.searchable ?? undefined,
          quickSearch: o?.quickSearch ?? undefined,
          filterable: o?.filterable ?? undefined,
          hide: o?.hide ?? undefined,
          playerType: o?.playerType ?? undefined,
          playerUrl: o?.playerUrl ?? undefined,
          clickSelector: o?.clickSelector ?? undefined,
        };
      }),
    });
    return { config, memberIds: members.siteIds };
  }

  /** 裁剪到上限：按 id 倒序保留最新的 10 个，其余删除 */
  async function pruneVersions() {
    // 表内行数天然很小（写路径总在裁剪），全量取 id 后再切比 OFFSET 更稳妥
    const ordered = await db
      .select({ id: configVersions.id })
      .from(configVersions)
      .orderBy(desc(configVersions.id));
    const stale = ordered.slice(VERSION_LIMIT);
    if (stale.length === 0) return;
    await db.delete(configVersions).where(
      inArray(
        configVersions.id,
        stale.map((r) => r.id),
      ),
    );
  }

  async function insertSnapshot(configJson: string, memberIds: number[]) {
    const [row] = await db
      .insert(configVersions)
      .values({
        configJson,
        enabledSiteIds: JSON.stringify(memberIds),
      })
      .returning();
    // 生成与回滚自动快照共用此入口，两条写路径都遵守上限
    await pruneVersions();
    return row!;
  }

  // 生成版本：把当前成员集合与配置存为快照
  router.post("/generate", async (c) => {
    const { config, memberIds } = await buildCurrentSnapshot();
    const row = await insertSnapshot(JSON.stringify(config), memberIds);
    return c.json({
      id: row!.id,
      createdAt: row!.createdAt.toISOString(),
      siteCount: memberIds.length,
    });
  });

  // 版本列表（元信息，倒序，仅默认方案）
  router.get("/", async (c) => {
    const rows = await db
      .select()
      .from(configVersions)
      .orderBy(desc(configVersions.id))
      .limit(VERSION_LIMIT);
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

  // 回滚：先把当前成员集合自动存为新快照（可撤销回滚），再恢复快照时刻的成员集合
  router.post("/:id/rollback", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的版本 id" }, 400);
    }
    const [version] = await db.select().from(configVersions).where(eq(configVersions.id, id));
    if (!version) return c.json({ error: "版本不存在" }, 404);

    const versionIds = JSON.parse(version.enabledSiteIds) as number[];
    const currentMembers = await getDefaultMembers(db);
    const allSites = await db.select({ id: sites.id }).from(sites);

    const plan = planRollback(
      allSites.map((s) => s.id),
      currentMembers.siteIds,
      versionIds,
    );

    // 回滚前自动快照当前状态
    const { config, memberIds } = await buildCurrentSnapshot();
    const autoSnapshot = await insertSnapshot(JSON.stringify(config), memberIds);

    // 应用成员集合恢复
    const nextMembers = [...versionIds.filter((id) => plan.missingIds.includes(id) === false)];
    await setDefaultMembers(db, {
      siteIds: nextMembers,
      parseIds: currentMembers.parseIds,
      liveMembers: currentMembers.liveMembers,
    });

    return c.json({
      autoSnapshotId: autoSnapshot.id,
      enabled: plan.addIds.length,
      disabled: plan.removeIds.length,
      missingIds: plan.missingIds,
    });
  });

  app.route("/api/config-versions", router);
}
