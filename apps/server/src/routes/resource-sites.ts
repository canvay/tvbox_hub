import { Hono } from "hono";
import { and, asc, desc, eq, inArray, like, max, sql } from "drizzle-orm";
import type { AppDatabase } from "../db/index.js";
import { healthChecks, resourceSites, sites } from "../db/schema.js";
import { checkHostConnectivity } from "../health/check.js";
import { resolveSourceForCreate, resolveSourceInput, sourceSet, sourceToDto } from "../source.js";
import type {
  HealthStatus,
  LastCheckInfo,
  ListingStatus,
  ResourceSite,
  ResourceSiteDetail,
  Site,
  SiteType,
  SpiderType,
} from "@tvbox-hub/shared";

const NAME_MAX = 100;
const REMARK_MAX = 500;
const BATCH_MAX = 100;
const RETENTION_PER_SITE = 10;

/** host 只接受域名[:端口]，统一小写作为身份 */
function normalizeHost(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const host = value.trim().toLowerCase();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return null;
  return host;
}

function toDto(
  row: typeof resourceSites.$inferSelect,
  interfaceCount: number,
  lastCheck: LastCheckInfo | null,
): ResourceSite {
  return {
    id: row.id,
    host: row.host,
    name: row.name,
    iconUrl: row.iconUrl,
    defaultInterfaceId: row.defaultInterfaceId,
    remark: row.remark,
    interfaceCount,
    healthStatus: row.healthStatus as HealthStatus,
    lastCheck,
    source: sourceToDto(row),
    listingStatus: row.listingStatus as ListingStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 真实站点管理路由：CRUD + 默认接口 + host 连通性检测。
 * 删除站点时其接口只解除关联（外键 onDelete set null）。
 */
export function registerResourceSiteRoutes(
  app: Hono,
  { db }: AppDatabase,
  { fetchFn = fetch }: { fetchFn?: typeof fetch } = {},
) {
  const router = new Hono();

  async function countsBySiteId(): Promise<Map<number, number>> {
    const rows = await db
      .select({ siteId: sites.siteId, count: sql<number>`count(*)` })
      .from(sites)
      .where(sql`${sites.siteId} is not null`)
      .groupBy(sites.siteId);
    return new Map(rows.map((r) => [r.siteId!, Number(r.count)]));
  }

  async function lastCheckBySiteId(): Promise<Map<number, LastCheckInfo>> {
    const latestIds = await db
      .select({ id: max(healthChecks.id) })
      .from(healthChecks)
      .groupBy(healthChecks.siteId);
    const result = new Map<number, LastCheckInfo>();
    if (!latestIds.length) return result;
    const rows = await db
      .select()
      .from(healthChecks)
      .where(
        inArray(
          healthChecks.id,
          latestIds.map((r) => r.id!),
        ),
      );
    for (const r of rows) {
      result.set(r.siteId, {
        ok: r.ok,
        latencyMs: r.latencyMs,
        reason: r.reason,
        checkedAt: r.checkedAt.toISOString(),
      });
    }
    return result;
  }

  async function dto(row: typeof resourceSites.$inferSelect): Promise<ResourceSite> {
    const [count, lastChecks, firstInterface] = await Promise.all([
      countsBySiteId(),
      lastCheckBySiteId(),
      db
        .select({ id: sites.id })
        .from(sites)
        .where(eq(sites.siteId, row.id))
        .orderBy(asc(sites.id))
        .limit(1),
    ]);
    const effective = {
      ...row,
      defaultInterfaceId: row.defaultInterfaceId ?? firstInterface[0]?.id ?? null,
    };
    return toDto(effective, count.get(row.id) ?? 0, lastChecks.get(row.id) ?? null);
  }

  /** 抓取到的站点名称落库：仅当名称非空且与当前不同时更新（名称允许重复） */
  async function applyDetectedName(
    row: typeof resourceSites.$inferSelect,
    name: string | null | undefined,
  ): Promise<string> {
    const detected = name?.trim();
    if (!detected || detected === row.name) return row.name;
    await db
      .update(resourceSites)
      .set({ name: detected, updatedAt: new Date() })
      .where(eq(resourceSites.id, row.id));
    return detected;
  }

  /** 抓取到的站点图标地址落库：非空且与当前不同时更新 */
  async function applyDetectedIcon(
    row: typeof resourceSites.$inferSelect,
    iconUrl: string | null | undefined,
  ): Promise<void> {
    const detected = iconUrl?.trim();
    if (!detected || detected === row.iconUrl) return;
    await db
      .update(resourceSites)
      .set({ iconUrl: detected, updatedAt: new Date() })
      .where(eq(resourceSites.id, row.id));
  }

  /** 检测一个站点：记录历史 + 更新站点健康状态与名称 + 滚动裁剪 */
  async function checkSite(row: typeof resourceSites.$inferSelect) {
    const result = await checkHostConnectivity(row.host, fetchFn);
    const finalName = await applyDetectedName(row, result.siteName);
    await applyDetectedIcon(row, result.iconUrl);
    await db.insert(healthChecks).values({
      siteId: row.id,
      ok: result.ok,
      latencyMs: result.latencyMs,
      reason: result.reason ?? null,
    });
    await db
      .update(resourceSites)
      .set({ healthStatus: result.ok ? "ok" : "failed", updatedAt: new Date() })
      .where(eq(resourceSites.id, row.id));
    await db.run(sql`DELETE FROM health_checks
      WHERE site_id = ${row.id}
        AND id NOT IN (
          SELECT id FROM health_checks WHERE site_id = ${row.id} ORDER BY id DESC LIMIT ${RETENTION_PER_SITE}
        )`);
    return {
      siteId: row.id,
      name: finalName,
      ok: result.ok,
      latencyMs: result.latencyMs,
      reason: result.reason,
    };
  }

  router.get("/", async (c) => {
    const search = c.req.query("search")?.trim();
    const health = c.req.query("health");
    const conds = [];
    if (search) conds.push(like(resourceSites.name, `%${search}%`));
    if (health) {
      if (!["unknown", "ok", "failed"].includes(health)) {
        return c.json({ error: "health 筛选值非法" }, 400);
      }
      conds.push(eq(resourceSites.healthStatus, health));
    }
    const rows = await db
      .select()
      .from(resourceSites)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(asc(resourceSites.name));
    const [counts, lastChecks, firstRows] = await Promise.all([
      countsBySiteId(),
      lastCheckBySiteId(),
      db
        .select({ siteId: sites.siteId, id: sql<number>`min(${sites.id})` })
        .from(sites)
        .where(sql`${sites.siteId} is not null`)
        .groupBy(sites.siteId),
    ]);
    const firstBySite = new Map(firstRows.map((r) => [r.siteId!, Number(r.id)]));
    return c.json({
      items: rows.map((r) =>
        toDto(
          { ...r, defaultInterfaceId: r.defaultInterfaceId ?? firstBySite.get(r.id) ?? null },
          counts.get(r.id) ?? 0,
          lastChecks.get(r.id) ?? null,
        ),
      ),
    });
  });

  /** 检测全部站点（手动按钮与定时器共用） */
  router.post("/check-all", async (c) => {
    const rows = await db.select().from(resourceSites);
    const results = await Promise.all(rows.map((row) => checkSite(row)));
    return c.json({ checked: results.length, results });
  });

  /** 批量检测指定站点 */
  router.post("/batch/check", async (c) => {
    const body = await c.req.json().catch(() => null);
    const ids = (body as { ids?: unknown } | null)?.ids;
    if (!Array.isArray(ids) || ids.length > BATCH_MAX) {
      return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    }
    const parsed = ids.map(Number);
    if (parsed.some((id) => !Number.isInteger(id) || id <= 0)) {
      return c.json({ error: "ids 必须是正整数数组" }, 400);
    }
    const unique = [...new Set(parsed)];
    if (!unique.length) return c.json({ checked: 0, missing: 0, results: [] });
    const rows = await db.select().from(resourceSites).where(inArray(resourceSites.id, unique));
    const results = await Promise.all(rows.map((row) => checkSite(row)));
    return c.json({
      checked: results.length,
      missing: unique.length - rows.length,
      results,
    });
  });

  /** 批量删除指定站点（接口只解除关联，不删除） */
  router.post("/batch/delete", async (c) => {
    const body = await c.req.json().catch(() => null);
    const ids = (body as { ids?: unknown } | null)?.ids;
    if (!Array.isArray(ids) || ids.length > BATCH_MAX) {
      return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    }
    const parsed = ids.map(Number);
    if (parsed.some((id) => !Number.isInteger(id) || id <= 0)) {
      return c.json({ error: "ids 必须是正整数数组" }, 400);
    }
    const unique = [...new Set(parsed)];
    if (!unique.length) return c.json({ deleted: 0, missing: 0 });
    const rows = await db
      .delete(resourceSites)
      .where(inArray(resourceSites.id, unique))
      .returning({ id: resourceSites.id });
    return c.json({ deleted: rows.length, missing: unique.length - rows.length });
  });

  router.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ error: "请求体必须是 JSON 对象" }, 400);
    }
    const b = body as Record<string, unknown>;
    const host = normalizeHost(b.host);
    if (!host) return c.json({ error: "host 必须是域名[:端口]格式" }, 400);
    const name = typeof b.name === "string" ? b.name.trim() : "";
    if (!name) return c.json({ error: "站点名称不能为空" }, 400);
    if (name.length > NAME_MAX) {
      return c.json({ error: `站点名称不能超过 ${NAME_MAX} 字` }, 400);
    }
    const remark = typeof b.remark === "string" ? b.remark.trim() : "";
    if (remark.length > REMARK_MAX) {
      return c.json({ error: `备注不能超过 ${REMARK_MAX} 字` }, 400);
    }

    const [existing] = await db
      .select({ id: resourceSites.id })
      .from(resourceSites)
      .where(sql`${resourceSites.host} = ${host}`)
      .limit(1);
    if (existing) {
      return c.json({ error: "host 已存在" }, 409);
    }

    // 不带来源时记为管理员手动添加；新建默认下架（列默认值）
    const source = await resolveSourceForCreate(db, b.source);
    if (!source.ok) return c.json({ error: source.error }, 400);
    const [row] = await db
      .insert(resourceSites)
      .values({
        host,
        name,
        remark: remark || null,
        ...sourceSet(source.value),
      })
      .returning();
    return c.json(await dto(row!), 201);
  });

  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const [current] = await db.select().from(resourceSites).where(eq(resourceSites.id, id));
    if (!current) return c.json({ error: "站点不存在" }, 404);

    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ error: "请求体必须是 JSON 对象" }, 400);
    }
    const b = body as Record<string, unknown>;
    const patch: Partial<typeof resourceSites.$inferInsert> = {};

    // 来源可改：未传 source 时保持不变
    if (b.source !== undefined) {
      const source = await resolveSourceInput(db, b.source);
      if (!source.ok) return c.json({ error: source.error }, 400);
      Object.assign(patch, sourceSet(source.value));
    }

    if (b.host !== undefined) {
      const host = normalizeHost(b.host);
      if (!host) return c.json({ error: "host 必须是域名[:端口]格式" }, 400);
      patch.host = host;
    }
    if (b.name !== undefined) {
      const name = typeof b.name === "string" ? b.name.trim() : "";
      if (!name) return c.json({ error: "站点名称不能为空" }, 400);
      if (name.length > NAME_MAX) {
        return c.json({ error: `站点名称不能超过 ${NAME_MAX} 字` }, 400);
      }
      patch.name = name;
    }
    if (b.remark !== undefined) {
      if (b.remark !== null && typeof b.remark !== "string") {
        return c.json({ error: "备注必须是字符串" }, 400);
      }
      const remark = typeof b.remark === "string" ? b.remark.trim() : "";
      if (remark.length > REMARK_MAX) {
        return c.json({ error: `备注不能超过 ${REMARK_MAX} 字` }, 400);
      }
      patch.remark = remark || null;
    }
    if (b.defaultInterfaceId !== undefined) {
      const v = b.defaultInterfaceId;
      if (v === null) {
        patch.defaultInterfaceId = null;
      } else {
        const defaultInterfaceId = Number(v);
        if (!Number.isInteger(defaultInterfaceId) || defaultInterfaceId <= 0) {
          return c.json({ error: "默认接口 id 必须是正整数或 null" }, 400);
        }
        const [api] = await db
          .select({ id: sites.id })
          .from(sites)
          .where(and(eq(sites.id, defaultInterfaceId), eq(sites.siteId, id)));
        if (!api) return c.json({ error: "默认接口必须属于该站点" }, 400);
        patch.defaultInterfaceId = defaultInterfaceId;
      }
    }
    if (Object.keys(patch).length === 0) {
      return c.json({ error: "没有需要更新的字段" }, 400);
    }

    const [conflict] = await db
      .select({ id: resourceSites.id })
      .from(resourceSites)
      .where(
        sql`${resourceSites.id} <> ${id} and ${resourceSites.host} = ${patch.host ?? current.host}`,
      )
      .limit(1);
    if (conflict) return c.json({ error: "host 已存在" }, 409);

    const [row] = await db
      .update(resourceSites)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(resourceSites.id, id))
      .returning();
    if (!row) return c.json({ error: "站点不存在" }, 404);
    return c.json(await dto(row));
  });

  router.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const [row] = await db
      .delete(resourceSites)
      .where(eq(resourceSites.id, id))
      .returning({ id: resourceSites.id });
    if (!row) return c.json({ error: "站点不存在" }, 404);
    return c.json({ ok: true });
  });

  /** 站点详情（含其下接口列表），供列表页点击查看 */
  router.get("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const [row] = await db.select().from(resourceSites).where(eq(resourceSites.id, id));
    if (!row) return c.json({ error: "站点不存在" }, 404);
    const interfaceRows = await db
      .select()
      .from(sites)
      .where(eq(sites.siteId, id))
      .orderBy(asc(sites.id));
    const body: ResourceSiteDetail = {
      site: await dto(row),
      interfaces: interfaceRows.map((r): Site => ({
        id: r.id,
        name: r.name,
        type: r.type as SiteType,
        url: r.url,
        remark: r.remark,
        ext: r.ext,
        jarId: r.jarId,
        spiderType: r.spiderType as SpiderType | null,
        host: r.host,
        siteId: r.siteId,
        siteName: row.name,
        source: sourceToDto(r),
        listingStatus: r.listingStatus as ListingStatus,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    };
    return c.json(body);
  });

  /** 手动检测单个站点 */
  router.post("/:id/check", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const [row] = await db.select().from(resourceSites).where(eq(resourceSites.id, id));
    if (!row) return c.json({ error: "站点不存在" }, 404);
    return c.json(await checkSite(row));
  });

  /** 站点检测历史（倒序，最近 50 条） */
  router.get("/:id/health-records", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const rows = await db
      .select()
      .from(healthChecks)
      .where(eq(healthChecks.siteId, id))
      .orderBy(desc(healthChecks.checkedAt))
      .limit(50);
    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        ok: r.ok,
        latencyMs: r.latencyMs,
        reason: r.reason,
        checkedAt: r.checkedAt.toISOString(),
      })),
    });
  });

  app.route("/api/resource-sites", router);
}

/** 供定时器与导入复用：检测全部站点（独立入口，不依赖 HTTP 上下文） */
export async function checkAllResourceSites(appDb: AppDatabase, fetchFn: typeof fetch = fetch) {
  const rows = await appDb.db.select().from(resourceSites);
  const results = await Promise.all(
    rows.map(async (row) => {
      const result = await checkHostConnectivity(row.host, fetchFn);
      const iconUrl = result.iconUrl?.trim();
      if (iconUrl && iconUrl !== row.iconUrl) {
        await appDb.db
          .update(resourceSites)
          .set({ iconUrl, updatedAt: new Date() })
          .where(eq(resourceSites.id, row.id));
      }
      const detected = result.siteName?.trim();
      if (detected && detected !== row.name) {
        await appDb.db
          .update(resourceSites)
          .set({ name: detected, updatedAt: new Date() })
          .where(eq(resourceSites.id, row.id));
      }
      await appDb.db.insert(healthChecks).values({
        siteId: row.id,
        ok: result.ok,
        latencyMs: result.latencyMs,
        reason: result.reason ?? null,
      });
      await appDb.db
        .update(resourceSites)
        .set({ healthStatus: result.ok ? "ok" : "failed", updatedAt: new Date() })
        .where(eq(resourceSites.id, row.id));
      await appDb.db.run(sql`DELETE FROM health_checks
        WHERE site_id = ${row.id}
          AND id NOT IN (
            SELECT id FROM health_checks WHERE site_id = ${row.id} ORDER BY id DESC LIMIT ${RETENTION_PER_SITE}
          )`);
      return { siteId: row.id, name: row.name, ok: result.ok, latencyMs: result.latencyMs };
    }),
  );
  return results;
}
