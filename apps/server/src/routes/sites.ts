import { Hono } from "hono";
import { and, asc, desc, eq, like, max, inArray, sql, type SQL } from "drizzle-orm";
import {
  HEALTH_STATUSES,
  SITE_TYPES,
  parseTvboxConfig,
  type HealthStatus,
  type LastCheckInfo,
  type ParsedSiteEntry,
  type Site,
  type SiteType,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { healthChecks, siteGroups, sites, type SiteRow } from "../db/schema.js";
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
    groupId: row.groupId,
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
  groupId?: number | null;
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

  if (b.groupId !== undefined) {
    // 分组可空；提供时必须是正整数
    if (b.groupId !== null && (!Number.isInteger(b.groupId) || (b.groupId as number) <= 0)) {
      return { ok: false, error: "分组 id 非法" };
    }
    value.groupId = (b.groupId as number | null) ?? null;
  }

  return { ok: true, value };
}

const SORTABLE = {
  name: sites.name,
  type: sites.type,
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

  // 列表：筛选（search/type/groupId/health）+ 排序（sort/order）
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
    if (q.groupId) {
      const groupId = Number(q.groupId);
      if (!Number.isInteger(groupId) || groupId <= 0) {
        return c.json({ error: "groupId 筛选值非法" }, 400);
      }
      conds.push(eq(sites.groupId, groupId));
    }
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
        groupId: v.value.groupId ?? null,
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

  /* ---------------- 配置导入（预览 / 执行） ---------------- */

  const IMPORT_TIMEOUT_MS = 10_000;
  /**
   * GitHub raw 直连在部分网络下被阻断，社区惯例是加镜像前缀抓取。
   * 仅对 raw.githubusercontent.com 的地址回退，镜像列表按需增删。
   */
  const GH_RAW_HOST = "raw.githubusercontent.com";
  const GH_MIRRORS = ["https://gh-proxy.org/"];

  interface FetchResult {
    text: string;
    /** 实际使用的来源标签（"直连" 或镜像名），用于前端提示 */
    via: string;
  }

  async function fetchConfigText(url: string): Promise<FetchResult> {
    const attempts: Array<{ label: string; url: string }> = [
      { label: "直连", url },
    ];
    if (url.includes(GH_RAW_HOST)) {
      for (const mirror of GH_MIRRORS) {
        attempts.push({ label: `镜像 ${new URL(mirror).host}`, url: mirror + url });
      }
    }
    const errors: string[] = [];
    for (const attempt of attempts) {
      try {
        const res = await fetchFn(attempt.url, {
          signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
          headers: { "User-Agent": "Mozilla/5.0 (TVBox Hub import)" },
        });
        if (!res.ok) {
          errors.push(`${attempt.label}: HTTP ${res.status}`);
          continue;
        }
        return { text: await res.text(), via: attempt.label };
      } catch (err) {
        const name = (err as { name?: string }).name;
        const reason =
          name === "TimeoutError" || name === "AbortError"
            ? `超时（${IMPORT_TIMEOUT_MS / 1000}s）`
            : String((err as Error).message ?? err).slice(0, 60);
        errors.push(`${attempt.label}: ${reason}`);
      }
    }
    throw new Error(`所有来源均失败 → ${errors.join("；")}`);
  }

  // 预览：抓取远程配置并解析，不落库；existing 标记库内已存在的 api（前端据此勾掉重复）
  router.post("/import/preview", async (c) => {
    const body = await c.req.json<{ url?: string }>().catch(() => null);
    const url = body?.url?.trim();
    if (!url || !/^https?:\/\/.+/i.test(url)) {
      return c.json({ error: "请提供 http(s):// 开头的配置地址" }, 400);
    }

    let fetched: FetchResult;
    try {
      fetched = await fetchConfigText(url);
    } catch (err) {
      return c.json({ error: `抓取失败：${(err as Error).message}` }, 502);
    }

    let parsed;
    try {
      parsed = parseTvboxConfig(fetched.text);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 422);
    }

    const existingUrls = new Set(
      (await db.select({ url: sites.url }).from(sites)).map((r) => r.url),
    );
    return c.json({
      sites: parsed.sites.map((s) => ({ ...s, existing: existingUrls.has(s.api) })),
      warnings: parsed.warnings,
      via: fetched.via,
    });
  });

  // 执行导入：创建选中站点并逐个自动测活（type 3 无法探测则保持未知）
  router.post("/import", async (c) => {
    const body = await c.req.json<{ sites?: unknown }>().catch(() => null);
    if (!body || !Array.isArray(body.sites)) {
      return c.json({ error: "请提供要导入的站点列表" }, 400);
    }
    if (body.sites.length === 0) {
      return c.json({ error: "未选择任何站点" }, 400);
    }

    // 服务端二次校验（不信任前端数据），跳过重复
    const existingUrls = new Set(
      (await db.select({ url: sites.url }).from(sites)).map((r) => r.url),
    );
    const toImport: ParsedSiteEntry[] = [];
    const skipped: string[] = [];
    for (const raw of body.sites as Array<Record<string, unknown>>) {
      const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null;
      const api = typeof raw.api === "string" && raw.api.trim() ? raw.api.trim() : null;
      const type = raw.type as SiteType;
      if (!name || !api || !SITE_TYPES.includes(type)) {
        skipped.push(`${name ?? api ?? "未知条目"}：数据不完整`);
        continue;
      }
      if (existingUrls.has(api)) {
        skipped.push(`${name}：接口地址已存在`);
        continue;
      }
      existingUrls.add(api); // 批内也去重
      toImport.push({ name, type, api, ext: typeof raw.ext === "string" ? raw.ext : undefined });
    }

    const inserted: SiteRow[] = [];
    for (const entry of toImport) {
      const [row] = await db
        .insert(sites)
        .values({
          name: entry.name,
          type: entry.type,
          url: entry.api,
          remark: "导入",
        })
        .returning();
      inserted.push(row!);
    }

    // 导入即自动测活（并行；type 3 跳过并保持 unknown）
    const checkResults = await Promise.all(
      inserted.map(async (site) => {
        if (site.type === 3) {
          return { name: site.name, ok: null as boolean | null, reason: "爬虫源无法探测" };
        }
        const result = await performCheck(site.type as SiteType, site.url, fetchFn);
        await db.insert(healthChecks).values({
          siteId: site.id,
          ok: result.ok,
          latencyMs: result.latencyMs,
          reason: result.reason ?? null,
        });
        await db
          .update(sites)
          .set({ healthStatus: result.ok ? "ok" : "failed" })
          .where(eq(sites.id, site.id));
        return { name: site.name, ok: result.ok, reason: result.reason };
      }),
    );

    return c.json({
      imported: inserted.length,
      skipped,
      checkResults,
    });
  });

  app.route("/api/sites", router);

  /* ---------------- 站点分组 ---------------- */

  const groupRouter = new Hono();

  // 分组列表（含每组站点数）
  groupRouter.get("/", async (c) => {
    const groups = await db.select().from(siteGroups).orderBy(asc(siteGroups.id));
    const allSites = await db.select({ id: sites.id, groupId: sites.groupId }).from(sites);
    return c.json({
      items: groups.map((g) => ({
        id: g.id,
        name: g.name,
        siteCount: allSites.filter((s) => s.groupId === g.id).length,
      })),
    });
  });

  groupRouter.post("/", async (c) => {
    const body = await c.req.json<{ name?: string }>().catch(() => null);
    const name = body?.name?.trim();
    if (!name) return c.json({ error: "分组名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "分组名称不能超过 50 字" }, 400);
    const dupe = await db.select().from(siteGroups).where(eq(siteGroups.name, name));
    if (dupe.length) return c.json({ error: "同名分组已存在" }, 409);
    const [row] = await db.insert(siteGroups).values({ name }).returning();
    return c.json({ id: row!.id, name: row!.name, siteCount: 0 }, 201);
  });

  groupRouter.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const body = await c.req.json<{ name?: string }>().catch(() => null);
    const name = body?.name?.trim();
    if (!name) return c.json({ error: "分组名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "分组名称不能超过 50 字" }, 400);
    const dupe = await db.select().from(siteGroups).where(eq(siteGroups.name, name));
    if (dupe.some((g) => g.id !== id)) return c.json({ error: "同名分组已存在" }, 409);
    const [row] = await db
      .update(siteGroups)
      .set({ name })
      .where(eq(siteGroups.id, id))
      .returning();
    if (!row) return c.json({ error: "分组不存在" }, 404);
    return c.json({ id: row.id, name: row.name });
  });

  // 删除分组：站点不删，group_id 由外键置空（回到未分组）
  groupRouter.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const [row] = await db.delete(siteGroups).where(eq(siteGroups.id, id)).returning();
    if (!row) return c.json({ error: "分组不存在" }, 404);
    return c.json({ ok: true });
  });

  app.route("/api/site-groups", groupRouter);
}
