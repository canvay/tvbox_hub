import { Hono } from "hono";
import { and, asc, desc, eq, like, max, inArray, or, sql, type SQL } from "drizzle-orm";
import {
  HEALTH_STATUSES,
  PARSE_TYPES,
  SCRIPT_SPIDER_TYPES,
  SITE_TYPES,
  SPIDER_TYPES,
  extractHost,
  inferSpiderType,
  parseTvboxConfig,
  type HealthStatus,
  type LastCheckInfo,
  type ParsedLiveEntry,
  type ParsedParseEntry,
  type ParsedSiteEntry,
  type ParsedSpiderEntry,
  type Site,
  type SiteType,
  type SpiderType,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import {
  healthChecks,
  liveChannels,
  liveGroups,
  parses,
  sites,
  spiderJars,
  type SiteRow,
} from "../db/schema.js";
import { performCheck } from "../health/check.js";
import { fetchConfigText, type FetchResult } from "../config-fetch.js";
import { enrichSpiderHosts } from "../spider-host.js";

const NAME_MAX = 100;
const REMARK_MAX = 500;
const TAG_MAX_COUNT = 20;
const TAG_MAX_LENGTH = 30;
const EXT_MAX = 2000;
const JAR_MAX = 500;
const STYLE_MAX = 100;

/** 库中 tags 为 JSON 数组字符串；容错解析，异常数据按无标签处理 */
function parseTags(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter((t): t is string => typeof t === "string")
      : [];
  } catch {
    return [];
  }
}

/** 校验并规范化传入标签：去空白、去空串、去重；返回错误时由调用方回 400 */
function normalizeTags(value: unknown): { ok: true; tags: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: "标签必须是字符串数组" };
  const tags: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") return { ok: false, error: "标签必须是字符串数组" };
    const tag = raw.trim();
    if (!tag) continue;
    if (tag.length > TAG_MAX_LENGTH) {
      return { ok: false, error: `单个标签不能超过 ${TAG_MAX_LENGTH} 字` };
    }
    if (!tags.includes(tag)) tags.push(tag);
  }
  if (tags.length > TAG_MAX_COUNT) {
    return { ok: false, error: `最多添加 ${TAG_MAX_COUNT} 个标签` };
  }
  return { ok: true, tags };
}

/** 资源站 host 入参校验：只接受裸域名[:端口]，不接受完整 URL 与注入字符 */
function cleanHost(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const host = value.trim();
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) ? host : null;
}

/** 行 → API 传输形态（时间转 ISO 字符串）；lastCheck 由调用方注入 */
function toDto(row: SiteRow, lastCheck: LastCheckInfo | null = null): Site {
  return {
    id: row.id,
    name: row.name,
    type: row.type as SiteType,
    url: row.url,
    portalUrl: row.portalUrl,
    remark: row.remark,
    tags: parseTags(row.tags),
    ext: row.ext,
    jar: row.jar,
    searchable: row.searchable as 0 | 1,
    quickSearch: row.quickSearch as 0 | 1,
    filterable: row.filterable as 0 | 1,
    hide: row.hide as 0 | 1,
    categories: parseTags(row.categories),
    style: row.style,
    spiderType: row.spiderType as SpiderType | null,
    host: row.host,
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
  tags?: string[];
  ext?: string | null;
  jar?: string | null;
  searchable?: 0 | 1;
  quickSearch?: 0 | 1;
  filterable?: 0 | 1;
  hide?: 0 | 1;
  categories?: string[];
  style?: string | null;
  spiderType?: SpiderType | null;
}

/**
 * 爬虫类型的最终取值：非 type=3 一律 null；显式传值（手动覆盖）优先；
 * 未传且新建或 URL 变化则按新 URL 重新推断；否则沿用原值。
 * 旧数据 spiderType 为空时也补一次推断。
 */
function resolveSpiderType(
  type: SiteType,
  url: string,
  explicit: SpiderType | null | undefined,
  current: SpiderType | null,
  urlChanged: boolean,
): SpiderType | null {
  if (type !== 3) return null;
  if (explicit !== undefined) return explicit;
  if (urlChanged || current === null) return inferSpiderType(url);
  return current;
}

function validateSiteInput(
  body: unknown,
  { partial = false, currentType }: { partial?: boolean; currentType?: SiteType } = {},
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
    if (typeof b.url !== "string" || !b.url.trim()) {
      return { ok: false, error: "接口地址不能为空" };
    }
    const effectiveType = (value.type ?? currentType) as SiteType | undefined;
    // type=3 爬虫源的 api 可以是 csp_ 类名或 ./demo.js 等非 URL 形式（TVBox 客户端同语义）
    if (effectiveType !== 3 && !/^https?:\/\/.+/i.test(b.url.trim())) {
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

  if (b.tags !== undefined) {
    const parsed = normalizeTags(b.tags);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    value.tags = parsed.tags;
  }

  // 扩展参数 / 站点 jar / 风格：可空字符串，按各自上限校验
  const textFields = [
    ["ext", EXT_MAX, "扩展参数"],
    ["jar", JAR_MAX, "站点 jar"],
    ["style", STYLE_MAX, "展示风格"],
  ] as const;
  for (const [field, max, label] of textFields) {
    const raw = b[field];
    if (raw === undefined) continue;
    if (raw !== null && typeof raw !== "string") {
      return { ok: false, error: `${label}必须是字符串或 null` };
    }
    if (typeof raw === "string" && raw.length > max) {
      return { ok: false, error: `${label}不能超过 ${max} 字` };
    }
    (value as Record<string, unknown>)[field] = raw === null ? null : (raw as string).trim() || null;
  }

  // 分类白名单：与标签共用上限规则
  if (b.categories !== undefined) {
    const parsed = normalizeTags(b.categories);
    if (!parsed.ok) {
      return { ok: false, error: `分类必须是字符串数组，单个不超过 ${TAG_MAX_LENGTH} 字` };
    }
    if (parsed.tags.length > TAG_MAX_COUNT) {
      return { ok: false, error: `最多添加 ${TAG_MAX_COUNT} 个分类` };
    }
    value.categories = parsed.tags;
  }

  // 四个 0/1 开关
  for (const key of ["searchable", "quickSearch", "filterable", "hide"] as const) {
    const raw = b[key];
    if (raw === undefined) continue;
    if (raw !== 0 && raw !== 1) {
      return { ok: false, error: `${key} 必须是 0 或 1` };
    }
    value[key] = raw;
  }

  if (b.spiderType !== undefined) {
    if (b.spiderType !== null && !SPIDER_TYPES.includes(b.spiderType as SpiderType)) {
      return { ok: false, error: `爬虫类型必须是 ${SPIDER_TYPES.join("/")} 之一或 null` };
    }
    value.spiderType = b.spiderType as SpiderType | null;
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
 * 站点管理路由：CRUD + 筛选排序 + 检测。
 * 挂载在 /api/* 鉴权中间件之后，无需自行处理登录态。
 * fetchFn 可注入（测试用 stub 替代真实上游）。
 */
export function registerSiteRoutes(
  app: Hono,
  { db }: AppDatabase,
  { fetchFn = fetch }: { fetchFn?: typeof fetch } = {},
) {
  const router = new Hono();

  // 标签选项：全量站点中出现的标签，按出现次数降序（供列表页多选筛选）
  router.get("/tags", async (c) => {
    const all = await db.select({ tags: sites.tags }).from(sites);
    const counts = new Map<string, number>();
    for (const row of all) {
      for (const tag of parseTags(row.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    const items = [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return c.json({ items });
  });

  // 列表：筛选（search/type/tag/spiderType/health）+ 排序（sort/order）
  // type / spiderType 支持多选：重复参数或逗号分隔；spiderType 作为 type=3 的细分条件
  router.get("/", async (c) => {
    const q = c.req.query();
    const multi = c.req.queries();
    const conds: SQL[] = [];
    const parseMulti = (values: string[] | undefined): string[] =>
      (values ?? [])
        .flatMap((value) => value.split(","))
        .map((value) => value.trim())
        .filter(Boolean);

    const typeValues = parseMulti(multi.type);
    const spiderValues = parseMulti(multi.spiderType);

    if (q.search) conds.push(like(sites.name, `%${q.search}%`));
    if (typeValues.length) {
      const types = typeValues.map(Number);
      if (types.some((type) => !SITE_TYPES.includes(type as SiteType))) {
        return c.json({ error: "type 筛选值非法" }, 400);
      }
      if (!spiderValues.length) conds.push(inArray(sites.type, types));
    }
    if (spiderValues.length) {
      if (spiderValues.some((s) => !SPIDER_TYPES.includes(s as SpiderType))) {
        return c.json({ error: "spiderType 筛选值非法" }, 400);
      }
      const spiderCond = and(
        eq(sites.type, 3),
        inArray(sites.spiderType, spiderValues as SpiderType[]),
      )!;
      const otherTypes = typeValues.map(Number).filter((type) => type !== 3);
      if (!typeValues.length) conds.push(spiderCond);
      else if (otherTypes.length) conds.push(or(inArray(sites.type, otherTypes), spiderCond)!);
      else conds.push(spiderCond);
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

    let rows = await db
      .select()
      .from(sites)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(order(SORTABLE[sortKey]));

    // 标签筛选：可多选（重复参数或逗号分隔），命中任一标签；tags 是 JSON 数组字符串
    const tags = (multi.tag ?? [])
      .flatMap((value) => value.split(","))
      .map((value) => value.trim())
      .filter(Boolean);
    if (tags.length) rows = rows.filter((row) => parseTags(row.tags).some((t) => tags.includes(t)));

    // 每个站点最近一次检测记录（按 id 最大者即最新），无记录的站点 lastCheck 为 null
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
        tags: JSON.stringify(v.value.tags ?? []),
        ext: v.value.ext ?? null,
        jar: v.value.jar ?? null,
        categories: JSON.stringify(v.value.categories ?? []),
        style: v.value.style ?? null,
        searchable: v.value.searchable ?? 1,
        quickSearch: v.value.quickSearch ?? 1,
        filterable: v.value.filterable ?? 1,
        hide: v.value.hide ?? 0,
        spiderType: resolveSpiderType(
          v.value.type!,
          v.value.url!,
          v.value.spiderType,
          null,
          true,
        ),
      })
      .returning();
    return c.json(toDto(row!), 201);
  });

  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const [current] = await db.select().from(sites).where(eq(sites.id, id));
    if (!current) return c.json({ error: "站点不存在" }, 404);
    const body = await c.req.json().catch(() => null);
    const v = validateSiteInput(body, { partial: true, currentType: current.type as SiteType });
    if (!v.ok) return c.json({ error: v.error }, 400);
    if (Object.keys(v.value).length === 0) {
      return c.json({ error: "没有需要更新的字段" }, 400);
    }
    const { tags, categories, spiderType, ...rest } = v.value;
    const effectiveType = (v.value.type ?? current.type) as SiteType;
    const effectiveUrl = v.value.url ?? current.url;
    const urlChanged = v.value.url !== undefined && v.value.url !== current.url;
    const resolvedSpiderType = resolveSpiderType(
      effectiveType,
      effectiveUrl,
      spiderType,
      current.spiderType as SpiderType | null,
      urlChanged,
    );
    const [row] = await db
      .update(sites)
      .set({
        ...rest,
        ...(tags !== undefined ? { tags: JSON.stringify(tags) } : {}),
        ...(categories !== undefined ? { categories: JSON.stringify(categories) } : {}),
        spiderType: resolvedSpiderType,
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

  /** 每站点保留的检测记录条数（滚动裁剪，老记录被最新挤出） */
  const RETENTION_PER_SITE = 10;

  /** 记录一次检测结果：写记录行 + 更新站点健康状态 + 裁剪超量旧记录 */
  async function recordResult(
    site: SiteRow,
    result: { ok: boolean; latencyMs: number; reason?: string; host?: string | null },
  ) {
    await db.insert(healthChecks).values({
      siteId: site.id,
      ok: result.ok,
      latencyMs: result.latencyMs,
      reason: result.reason ?? null,
    });
    // js 爬虫源检测时解析出的 host 顺手落库，供后续检测与展示复用
    const patch: { healthStatus: string; updatedAt: Date; host?: string } = {
      healthStatus: result.ok ? "ok" : "failed",
      updatedAt: new Date(),
    };
    if (result.host && result.host !== site.host) patch.host = result.host;
    await db.update(sites).set(patch).where(eq(sites.id, site.id));
    await db.run(sql`DELETE FROM health_checks
      WHERE site_id = ${site.id}
        AND id NOT IN (
          SELECT id FROM health_checks WHERE site_id = ${site.id} ORDER BY id DESC LIMIT ${RETENTION_PER_SITE}
        )`);
  }

  /* ---------------- 批量操作（注册在 /:id/* 之前，避免被动态路由吞掉） ---------------- */

  const BATCH_MAX = 100;

  /** 从 { ids: number[] } 解析出批量站点 id；非法返回 null */
  function parseBatchIds(body: unknown): number[] | null {
    const raw = (body as { ids?: unknown } | null)?.ids;
    if (!Array.isArray(raw) || raw.length > BATCH_MAX) return null;
    const ids = raw.map(Number);
    if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
    return [...new Set(ids)];
  }

  // 批量检测：只对给定 id 探测并落库，不存在的 id 计入 missing
  router.post("/batch/check", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) {
      return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    }
    if (ids.length === 0) return c.json({ checked: 0, missing: 0, results: [] });

    const rows = await db.select().from(sites).where(inArray(sites.id, ids));
    const settled = await Promise.all(
      rows.map(async (site) => ({
        site,
        result: await performCheck(site.type as SiteType, site.url, fetchFn, {
          spiderType: site.spiderType,
          host: site.host,
        }),
      })),
    );
    for (const { site, result } of settled) await recordResult(site, result);
    return c.json({
      checked: settled.length,
      missing: ids.length - rows.length,
      results: settled.map(({ site, result }) => ({
        siteId: site.id,
        name: site.name,
        ok: result.ok,
        latencyMs: result.latencyMs,
        reason: result.reason,
      })),
    });
  });

  // 批量删除：级联清理检测记录与方案成员
  router.post("/batch/delete", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) {
      return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    }
    if (ids.length === 0) return c.json({ deleted: 0, missing: 0 });
    const rows = await db
      .delete(sites)
      .where(inArray(sites.id, ids))
      .returning({ id: sites.id });
    return c.json({ deleted: rows.length, missing: ids.length - rows.length });
  });

  // 手动检测：单站点
  router.post("/:id/check", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的站点 id" }, 400);
    }
    const [site] = await db.select().from(sites).where(eq(sites.id, id));
    if (!site) return c.json({ error: "站点不存在" }, 404);

    const result = await performCheck(site.type as SiteType, site.url, fetchFn, {
      spiderType: site.spiderType,
      host: site.host,
    });
    await recordResult(site, result);
    return c.json({
      siteId: site.id,
      name: site.name,
      ok: result.ok,
      latencyMs: result.latencyMs,
      reason: result.reason,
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

  // 预览：抓取远程配置并解析，不落库
  // sites/parses 的 existing 标记库内已存在（前端据此默认勾掉），
  // lives 的 groupExists 标记同名直播分组已存在（导入将并入）
  router.post("/import/preview", async (c) => {
    const body = await c.req.json<{ url?: string }>().catch(() => null);
    const url = body?.url?.trim();
    if (!url || !/^https?:\/\/.+/i.test(url)) {
      return c.json({ error: "请提供 http(s):// 开头的配置地址" }, 400);
    }

    let fetched: FetchResult;
    try {
      fetched = await fetchConfigText(url, fetchFn);
    } catch (err) {
      return c.json({ error: `抓取失败：${(err as Error).message}` }, 502);
    }

    let parsed;
    try {
      // baseUrl 供 spider 相对路径补全（相对配置源地址，与 TVBox 客户端一致）
      parsed = parseTvboxConfig(fetched.text, { baseUrl: url });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 422);
    }
    // 非 jar 爬虫源：抓脚本内容解析资源站 host（jar 类型跳过，失败不阻断预览）
    await enrichSpiderHosts(parsed.sites, fetchFn);

    const [existingSiteUrls, existingParseUrls, existingGroupNames, existingSpiderUrls] =
      await Promise.all([
        db.select({ url: sites.url }).from(sites),
        db.select({ url: parses.url }).from(parses),
        db.select({ name: liveGroups.name }).from(liveGroups),
        db.select({ url: spiderJars.url }).from(spiderJars),
      ]);
    const siteUrls = new Set(existingSiteUrls.map((r) => r.url));
    const parseUrls = new Set(existingParseUrls.map((r) => r.url));
    const groupNames = new Set(existingGroupNames.map((r) => r.name));
    const spiderUrls = new Set(existingSpiderUrls.map((r) => r.url));

    return c.json({
      sites: parsed.sites.map((s) => ({ ...s, existing: siteUrls.has(s.api) })),
      lives: parsed.lives.map((l) => ({ ...l, groupExists: groupNames.has(l.name) })),
      parses: parsed.parses.map((p) => ({ ...p, existing: parseUrls.has(p.url) })),
      spiders: parsed.spiders.map((s) => ({ ...s, existing: spiderUrls.has(s.url) })),
      warnings: parsed.warnings,
      via: fetched.via,
      // 配置原文：供解析结果页的可折叠 JSON 区块展示
      text: fetched.text,
    });
  });

  // 执行导入：创建选中条目（站点自动检测，type 3 无法探测则保持未知）
  // 站点/解析器条目可带 overwrite: true —— 地址命中库内时改为覆盖更新
  // （更新 name/type；地址是匹配键不变；站点标签、备注、检测历史全部保留；爬虫类型随类型变化重推）
  // 直播条目（票 21）：按组名复用已有分组（无则新建），组内建一条频道（urls=[地址]）
  router.post("/import", async (c) => {
    const body = await c.req
      .json<{ sites?: unknown; lives?: unknown; parses?: unknown; spiders?: unknown; tag?: unknown }>()
      .catch(() => null);
    if (!body) {
      return c.json({ error: "请提供要导入的条目列表" }, 400);
    }
    const rawSites = Array.isArray(body.sites) ? body.sites : [];
    const rawLives = Array.isArray(body.lives) ? body.lives : [];
    const rawParses = Array.isArray(body.parses) ? body.parses : [];
    const rawSpiders = Array.isArray(body.spiders) ? body.spiders : [];
    if (
      rawSites.length === 0 &&
      rawLives.length === 0 &&
      rawParses.length === 0 &&
      rawSpiders.length === 0
    ) {
      return c.json({ error: "未选择任何条目" }, 400);
    }

    const skipped: string[] = [];

    // 外部源名称作为标签统一打到本次导入的站点上（超长截断到标签上限）
    const sourceTag =
      typeof body.tag === "string" && body.tag.trim()
        ? body.tag.trim().slice(0, TAG_MAX_LENGTH)
        : null;

    /* ---------------- 站点 ---------------- */
    const existingRows = await db
      .select({
        id: sites.id,
        url: sites.url,
        type: sites.type,
        spiderType: sites.spiderType,
        tags: sites.tags,
      })
      .from(sites);
    const existingByUrl = new Map(existingRows.map((r) => [r.url, r]));
    const existingById = new Map(existingRows.map((r) => [r.id, r]));
    const toImport: ParsedSiteEntry[] = [];
    const toUpdate: Array<{
      id: number;
      name: string;
      type: SiteType;
      api: string;
      tags: string[];
    }> = [];
    const seenBatch = new Set<string>(); // 批内去重：同一 api 只处理一次
    for (const raw of rawSites as Array<Record<string, unknown>>) {
      const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null;
      const api = typeof raw.api === "string" && raw.api.trim() ? raw.api.trim() : null;
      const type = raw.type as SiteType;
      if (!name || !api || !SITE_TYPES.includes(type)) {
        skipped.push(`${name ?? api ?? "未知条目"}：数据不完整`);
        continue;
      }
      if (seenBatch.has(api)) {
        skipped.push(`${name}：批内重复`);
        continue;
      }
      seenBatch.add(api);
      const existing = existingByUrl.get(api);
      if (existing !== undefined) {
        // 已存在：显式标记覆盖才更新，否则维持跳过（导入不冲掉手动整理的成果）
        if (raw.overwrite === true) {
          const existingTags = parseTags(existing.tags);
          const tags =
            sourceTag && !existingTags.includes(sourceTag)
              ? [...existingTags, sourceTag]
              : existingTags;
          toUpdate.push({ id: existing.id, name, type, api, tags });
        } else {
          skipped.push(`${name}：接口地址已存在`);
        }
        continue;
      }
      toImport.push({
        name,
        type,
        api,
        // js 爬虫源沿用预览解析出的 host；其余爬虫类型跳过，常规站点取 api 域名
        host: type === 3 ? cleanHost(raw.host) : extractHost(api),
        ext: typeof raw.ext === "string" ? raw.ext : undefined,
        jar: typeof raw.jar === "string" && raw.jar.trim() ? raw.jar.trim().slice(0, JAR_MAX) : null,
        categories: Array.isArray(raw.categories)
          ? (raw.categories as unknown[])
              .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
              .map((v) => v.trim().slice(0, TAG_MAX_LENGTH))
              .slice(0, TAG_MAX_COUNT)
          : [],
        style: typeof raw.style === "string" ? raw.style.trim().slice(0, STYLE_MAX) || undefined : undefined,
        searchable: raw.searchable === 0 ? 0 : 1,
        quickSearch: raw.quickSearch === 0 ? 0 : 1,
        filterable: raw.filterable === 0 ? 0 : 1,
        hide: raw.hide === 1 ? 1 : 0,
      });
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
          tags: JSON.stringify(sourceTag ? [sourceTag] : []),
          // 导入执行以服务端推断为准，不信任预览 payload
          spiderType: entry.type === 3 ? inferSpiderType(entry.api) : null,
          host: entry.host,
          ext: entry.ext ?? null,
          jar: entry.jar ?? null,
          categories: JSON.stringify(entry.categories ?? []),
          style: entry.style ?? null,
          searchable: entry.searchable ?? 1,
          quickSearch: entry.quickSearch ?? 1,
          filterable: entry.filterable ?? 1,
          hide: entry.hide ?? 0,
        })
        .returning();
      inserted.push(row!);
    }

    // 覆盖更新：只动 name/type，标签仅追加本次外部源名称，不动备注/检测历史，也不再自动检测
    // 爬虫类型仅当类型变化时才重推，否则保留原值（可能是手选覆盖）
    for (const entry of toUpdate) {
      const existing = existingById.get(entry.id)!;
      const spiderType =
        entry.type === 3
          ? existing.type === 3 && existing.spiderType
            ? (existing.spiderType as SpiderType)
            : inferSpiderType(entry.api)
          : null;
      await db
        .update(sites)
        .set({
          name: entry.name,
          type: entry.type,
          spiderType,
          tags: JSON.stringify(entry.tags),
          updatedAt: new Date(),
        })
        .where(eq(sites.id, entry.id));
    }

    /* ---------------- 直播（一组一频道，组名复用） ---------------- */
    const LIVENESS_NAME_MAX = 50;
    const LIVE_URL_MAX = 500;
    let livesImported = 0;
    // 组名 → 组 id 缓存，避免逐条查询；导入过程中新建的组也进缓存
    const groupNameCache = new Map<string, number>();
    for (const raw of rawLives as Array<Record<string, unknown>>) {
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      const url = typeof raw.url === "string" ? raw.url.trim() : "";
      if (!name || name.length > LIVENESS_NAME_MAX || !url || url.length > LIVE_URL_MAX) {
        skipped.push(`${name || "未知直播条目"}：直播数据不完整`);
        continue;
      }
      let groupId = groupNameCache.get(name);
      if (groupId === undefined) {
        const [group] = await db.select().from(liveGroups).where(eq(liveGroups.name, name));
        if (group) {
          groupId = group.id;
        } else {
          const [created] = await db.insert(liveGroups).values({ name }).returning();
          groupId = created!.id;
        }
        groupNameCache.set(name, groupId);
      }
      // 同组内同地址的频道去重跳过（重复导入同一配置不产生重复频道）
      const groupChannels = await db
        .select({ urls: liveChannels.urls })
        .from(liveChannels)
        .where(eq(liveChannels.groupId, groupId));
      const alreadyThere = groupChannels.some((ch) => {
        try {
          return (JSON.parse(ch.urls) as string[]).includes(url);
        } catch {
          return false;
        }
      });
      if (alreadyThere) {
        skipped.push(`${name}：直播频道地址已存在于同名分组`);
        continue;
      }
      await db.insert(liveChannels).values({ groupId, name, urls: JSON.stringify([url]) });
      livesImported++;
    }

    /* ---------------- 解析器 ---------------- */
    const PARSE_URL_MAX = 500;
    const parseRows = await db.select({ id: parses.id, url: parses.url }).from(parses);
    const parseByUrl = new Map(parseRows.map((r) => [r.url, r.id]));
    const seenParseBatch = new Set<string>();
    let parsesImported = 0;
    let parsesUpdated = 0;
    for (const raw of rawParses as Array<Record<string, unknown>>) {
      const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null;
      const url = typeof raw.url === "string" && raw.url.trim() ? raw.url.trim() : null;
      const type = raw.type as number;
      if (!name || !url || url.length > PARSE_URL_MAX || !PARSE_TYPES.includes(type as never)) {
        skipped.push(`${name ?? url ?? "未知解析器条目"}：解析器数据不完整`);
        continue;
      }
      if (seenParseBatch.has(url)) {
        skipped.push(`${name}：批内重复`);
        continue;
      }
      seenParseBatch.add(url);
      const existingId = parseByUrl.get(url);
      if (existingId !== undefined) {
        if (raw.overwrite === true) {
          await db
            .update(parses)
            .set({ name, type, updatedAt: new Date() })
            .where(eq(parses.id, existingId));
          parsesUpdated++;
        } else {
          skipped.push(`${name}：解析器地址已存在`);
        }
        continue;
      }
      await db.insert(parses).values({ name, type, url });
      parsesImported++;
    }

    /* ---------------- spider jar（票 25）：url 匹配键，overwrite 覆盖更新名称 ---------------- */
    const SPIDER_URL_MAX = 500;
    const spiderRows = await db.select({ id: spiderJars.id, url: spiderJars.url }).from(spiderJars);
    const spiderByUrl = new Map(spiderRows.map((r) => [r.url, r.id]));
    const seenSpiderBatch = new Set<string>();
    let spidersImported = 0;
    let spidersUpdated = 0;
    for (const raw of rawSpiders as Array<Record<string, unknown>>) {
      const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null;
      const url = typeof raw.url === "string" && raw.url.trim() ? raw.url.trim() : null;
      if (!name || !url || url.length > SPIDER_URL_MAX || !/^https?:\/\/.+/i.test(url)) {
        skipped.push(`${name ?? url ?? "未知 spider 条目"}：spider 数据不完整`);
        continue;
      }
      if (seenSpiderBatch.has(url)) {
        skipped.push(`${name}：批内重复`);
        continue;
      }
      seenSpiderBatch.add(url);
      const existingId = spiderByUrl.get(url);
      if (existingId !== undefined) {
        if (raw.overwrite === true) {
          await db.update(spiderJars).set({ name }).where(eq(spiderJars.id, existingId));
          spidersUpdated++;
        } else {
          skipped.push(`${name}：spider 地址已存在`);
        }
        continue;
      }
      await db.insert(spiderJars).values({ name, url });
      spidersImported++;
    }

    // 导入即自动检测（并行；jar/非 js 爬虫跳过，js 走脚本+资源站探测）
    const checkResults = await Promise.all(
      inserted.map(async (site) => {
        if (
          site.type === 3 &&
          !SCRIPT_SPIDER_TYPES.includes(site.spiderType as (typeof SCRIPT_SPIDER_TYPES)[number])
        ) {
          return { name: site.name, ok: null as boolean | null, reason: "爬虫源无法探测" };
        }
        const result = await performCheck(site.type as SiteType, site.url, fetchFn, {
          spiderType: site.spiderType,
          host: site.host,
        });
        await db.insert(healthChecks).values({
          siteId: site.id,
          ok: result.ok,
          latencyMs: result.latencyMs,
          reason: result.reason ?? null,
        });
        const patch: { healthStatus: string; host?: string } = {
          healthStatus: result.ok ? "ok" : "failed",
        };
        if (result.host && result.host !== site.host) patch.host = result.host;
        await db.update(sites).set(patch).where(eq(sites.id, site.id));
        return { name: site.name, ok: result.ok, reason: result.reason };
      }),
    );

    return c.json({
      imported: inserted.length,
      updated: toUpdate.length,
      livesImported,
      parsesImported,
      parsesUpdated,
      spidersImported,
      spidersUpdated,
      skipped,
      checkResults,
    });
  });

  app.route("/api/sites", router);
}
