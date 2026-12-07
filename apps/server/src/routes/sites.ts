import { Hono } from "hono";
import { and, asc, desc, eq, like, type SQL } from "drizzle-orm";
import {
  HEALTH_STATUSES,
  SITE_TYPES,
  type HealthStatus,
  type Site,
  type SiteType,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { sites, type SiteRow } from "../db/schema.js";

const NAME_MAX = 100;
const REMARK_MAX = 500;

/** 行 → API 传输形态（时间转 ISO 字符串） */
function toDto(row: SiteRow): Site {
  return {
    id: row.id,
    name: row.name,
    type: row.type as SiteType,
    url: row.url,
    portalUrl: row.portalUrl,
    remark: row.remark,
    enabled: row.enabled,
    healthStatus: row.healthStatus as HealthStatus,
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
 * 站点管理路由：CRUD + 筛选排序。
 * 挂载在 /api/* 鉴权中间件之后，无需自行处理登录态。
 */
export function registerSiteRoutes(app: Hono, { db }: AppDatabase) {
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

    return c.json({ items: rows.map(toDto) });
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

  app.route("/api/sites", router);
}
