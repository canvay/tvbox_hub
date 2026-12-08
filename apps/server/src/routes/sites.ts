import { Hono } from "hono";
import { and, asc, desc, eq, like, max, inArray, sql, type SQL } from "drizzle-orm";
import {
  HEALTH_STATUSES,
  SITE_TYPES,
  type HealthStatus,
  type LastCheckInfo,
  type Site,
  type SiteType,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { healthChecks, sites, type SiteRow } from "../db/schema.js";
import { performCheck } from "../health/check.js";

const NAME_MAX = 100;
const REMARK_MAX = 500;

/** 行 → API 传输形态（时间转 ISO 字符串）；lastCheck 由调用方注入 */
function toDto(row: SiteRow, lastCheck: LastCheckInfo | null = null): Site {
  return {
    id: row.id,
    name: row.name,
    type: row.type as SiteType,
    url: row.url,
    portalUrl: row.portalUrl,
    remark: row.remark,
    enabled: row.enabled,
    healthStatus: row.healthStatus as HealthStatus,
    lastCheck,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface SiteInput {
  name: string;
  type: SiteType;
  url: string;
  portalUrl?: string;
  remark?: string;
  enabled?: boolean;
}

function validateSiteInput(
  body: unknown,
  { partial = false }: { partial?: boolean } = {},
): { ok: true; value: Partial<SiteInput> } | { ok: false; error: string } {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return { ok: false, error: "请求体必须是 JSON 对象" };

  const value: Partial<SiteInput> = {};

  if (b.name !== undefined || !partial) {
    if (typeof b.name !== "string" || !b.name.trim()) {
      return { ok: false, error: "站点名称不能为空" };
    }
    if (b.name.trim().length > NAME_MAX) {
      return { ok: false, error: `站点名称不能超过 ${NAME_MAX} 字` };
    }
    value.name = b.name.trim();
  }

  if (b.type !== undefined || !partial) {
    if (!SITE_TYPES.includes(b.type as SiteType)) {
      return { ok: false, error: `站点类型必须是 ${SITE_TYPES.join("/")} 之一` };
    }
    value.type = b.type as SiteType;
  }

  if (b.url !== undefined || !partial) {
    if (typeof b.url !== "string" || !/^https?:\/\/.+/i.test(b.url.trim())) {
      return { ok: false, error: "接口地址必须是 http(s):// 开头的合法 URL" };
    }
    value.url = b.url.trim();
  }

  if (b.portalUrl !== undefined) {
    if (b.portalUrl !== null && typeof b.portalUrl !== "string") {
      return { ok: false, error: "官网地址必须是字符串" };
    }
    if (b.portalUrl && !/^https?:\/\/.+/i.test(b.portalUrl.trim())) {
      return { ok: false, error: "官网地址必须是 http(s):// 开头的合法 URL" };
    }
    value.portalUrl = b.portalUrl?.trim() || undefined;
  }

  if (b.remark !== undefined) {
    if (b.remark !== null && typeof b.remark !== "string") {
      return { ok: false, error: "备注必须是字符串" };
    }
    if (b.remark && b.remark.length > REMARK_MAX) {
      return { ok: false, error: `备注不能超过 ${REMARK_MAX} 字` };
    }
    value.remark = b.remark?.trim() || undefined;
  }

  if (b.enabled !== undefined) {
    if (typeof b.enabled !== "boolean") {
      return { ok: false, error: "启用状态必须是布尔值" };
    }
    value.enabled = b.enabled;
  }

  return { ok: true, value };
}

const SORTABLE = {
  name: sites.name,
  type: sites.type,
  enabled: sites.enabled,
  healthStatus: sites.healthStatus,
  createdAt: sites.createdAt,
  updatedAt: sites.updatedAt,
} as const;

/**
 * 站点管理路由：CRUD + 筛选排序 + 测活。
 * 挂载在 /api/* 鉴权中间件之后，无需自行处理登录态。
 * fetchFn 可注入（测试用 stub 替代真实上游）。
 */
export function registerSiteRoutes(
  app: Hono,
  { db }: AppDatabase,
  { fetchFn = fetch }: { fetchFn?: typeof fetch } = {},
) {
  const router = new Hono();

  // 列表：筛选（search/type/enabled/health）+ 排序（sort/order）
  router.get("/", async (c) => {
    const q = c.req.query();
    const conds: SQL[] = [];

    if (q.search) conds.push(like(sites.name, `%${q.search}%`));
    if (q.type) {
      const type = Number(q.type);
      if (!SITE_TYPES.includes(type as SiteType)) {
        return c.json({ error: "type 筛选值非法" }, 400);
      }
      conds.push(eq(sites.type, type));
    }
    if (q.enabled === "true") conds.push(eq(sites.enabled, true));
    if (q.enabled === "false") conds.push(eq(sites.enabled, false));
    if (q.health) {
      if (!HEALTH_STATUSES.includes(q.health as HealthStatus)) {
        return c.json({ error: "health 筛选值非法" }, 400);
      }
      conds.push(eq(sites.healthStatus, q.health));
    }

    const sortKey = (q.sort ?? "createdAt") as keyof typeof SORTABLE;
    if (!(sortKey in SORTABLE)) return c.json({ error: "sort 字段非法" }, 400);
    const order = q.order === "asc" ? asc : desc;

    const rows = await db
      .select()
      .from(sites)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(order(SORTABLE[sortKey]));

    // 每个站点最近一次测活记录（按 id 最大者即最新），无记录的站点 lastCheck 为 null
    const latestIds = await db
      .select({ id: max(healthChecks.id) })
      .from(healthChecks)
      .groupBy(healthChecks.siteId);
    const lastCheckMap = new Map<number, LastCheckInfo>();
    if (latestIds.length) {
      const latest = await db
        .select()
        .from(healthChecks)
        .where(inArray(healthChecks.id, latestIds.map((r) => r.id!)));
      for (const r of latest) {
        lastCheckMap.set(r.siteId, {
          ok: r.ok,
          latencyMs: r.latencyMs,
          reason: r.reason,
          checkedAt: r.checkedAt.toISOString(),
        });
      }
    }

    return c.json({
      items: rows.map((row) => toDto(row, lastCheckMap.get(row.id) ?? null)),
    });
  });

  router.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const v = validateSiteInput(body);
    if (!v.ok) return c.json({ error: v.error }, 400);
    const [row] = await db
      .insert(sites)
      .values({
        name: v.value.name!,
        type: v.value.type!,
        url: v.value.url!,
        portalUrl: v.value.portalUrl ?? null,
        remark: v.value.remark ?? null,
        enabled: v.value.enabled ?? true,
      })
      .returning();
    return c.json(toDto(row!), 201);
  });

  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const body = await c.req.json().catch(() => null);
    const v = validateSiteInput(body, { partial: true });
    if (!v.ok) return c.json({ error: v.error }, 400);
    if (Object.keys(v.value).length === 0) {
      return c.json({ error: "没有需要更新的字段" }, 400);
    }
    const [row] = await db
      .update(sites)
      .set({
        ...v.value,
        portalUrl: v.value.portalUrl ?? null,
        remark: v.value.remark ?? null,
        updatedAt: new Date(),
      })
      .where(eq(sites.id, id))
      .returning();
    if (!row) return c.json({ error: "站点不存在" }, 404);
    return c.json(toDto(row));
  });

  router.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const [row] = await db.delete(sites).where(eq(sites.id, id)).returning();
    if (!row) return c.json({ error: "站点不存在" }, 404);
    return c.json({ ok: true });
  });

  /** 每站点保留的测活记录条数（滚动裁剪，老记录被最新挤出） */
  const RETENTION_PER_SITE = 10;

  /** 记录一次测活结果：写记录行 + 更新站点健康状态 + 裁剪超量旧记录 */
  async function recordResult(site: SiteRow, result: { ok: boolean; latencyMs: number; reason?: string }) {
    await db.insert(healthChecks).values({
      siteId: site.id,
      ok: result.ok,
      latencyMs: result.latencyMs,
      reason: result.reason ?? null,
    });
    await db
      .update(sites)
      .set({ healthStatus: result.ok ? "ok" : "failed", updatedAt: new Date() })
      .where(eq(sites.id, site.id));
    await db.run(sql`DELETE FROM health_checks
      WHERE site_id = ${site.id}
        AND id NOT IN (
          SELECT id FROM health_checks WHERE site_id = ${site.id} ORDER BY id DESC LIMIT ${RETENTION_PER_SITE}
        )`);
  }

  // 手动测活：单站点
  router.post("/:id/check", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const [site] = await db.select().from(sites).where(eq(sites.id, id));
    if (!site) return c.json({ error: "站点不存在" }, 404);

    const result = await performCheck(site.type as SiteType, site.url, fetchFn);
    await recordResult(site, result);
    return c.json({
      siteId: site.id,
      name: site.name,
      ok: result.ok,
      latencyMs: result.latencyMs,
      reason: result.reason,
    });
  });

  // 手动测活：全部站点（并行探测）
  router.post("/check-all", async (c) => {
    const all = await db.select().from(sites).orderBy(asc(sites.id));
    const settled = await Promise.all(
      all.map(async (site) => ({
        site,
        result: await performCheck(site.type as SiteType, site.url, fetchFn),
      })),
    );
    for (const { site, result } of settled) {
      await recordResult(site, result);
    }
    return c.json({
      checked: settled.length,
      results: settled.map(({ site, result }) => ({
        siteId: site.id,
        name: site.name,
        ok: result.ok,
        latencyMs: result.latencyMs,
        reason: result.reason,
      })),
    });
  });

  // 健康记录历史（倒序，最近 50 条）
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

  app.route("/api/sites", router);
}
