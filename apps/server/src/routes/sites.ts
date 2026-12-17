import { Hono } from "hono";
import { and, asc, desc, eq, like, max, inArray, or, sql, type SQL } from "drizzle-orm";
import {
  PARSE_TYPES,
  SCRIPT_SPIDER_TYPES,
  SITE_TYPES,
  SPIDER_TYPES,
  extractHost,
  inferSpiderType,
  joinGroupName,
  normalizeLiveLines,
  parseJarAddress,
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
  externalLiveSources,
  healthChecks,
  liveGroups,
  parses,
  resourceSites,
  sites,
  spiderJars,
  type SiteRow,
} from "../db/schema.js";
import { checkHostConnectivity } from "../health/check.js";
import { importParsedGroups } from "./lives.js";
import { upsertExternalLiveSource } from "./external-live-sources.js";
import { fetchConfigText, type FetchResult } from "../config-fetch.js";
import { enrichSpiderHosts, loadRuleText } from "../spider-host.js";

const NAME_MAX = 100;
const REMARK_MAX = 500;
const EXT_MAX = 2000;
const JAR_MAX = 500;

/** 资源站 host 入参校验：只接受裸域名[:端口]，不接受完整 URL 与注入字符 */
function cleanHost(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const host = value.trim().toLowerCase();
  return /^[a-z0-9.-]+(:\d{1,5})?$/.test(host) ? host : null;
}

/** 行 → API 传输形态（时间转 ISO 字符串）；lastCheck 由调用方注入 */
function toDto(
  row: SiteRow,
  lastCheck: LastCheckInfo | null = null,
  siteName: string | null = null,
): Site {
  return {
    id: row.id,
    siteId: row.siteId,
    siteName,
    name: row.name,
    type: row.type as SiteType,
    url: row.url,
    remark: row.remark,
    ext: row.ext,
    jarId: row.jarId,
    spiderType: row.spiderType as SpiderType | null,
    host: row.host,
      createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface SiteInput {
  name: string;
  type: SiteType;
  url: string;
  remark?: string;
  ext?: string | null;
  jarId?: number | null;
  spiderType?: SpiderType | null;
  /** 所属真实站点；显式 null 表示解除关联，省略则按 host 自动匹配 */
  siteId?: number | null;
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

  if (b.remark !== undefined) {
    if (b.remark !== null && typeof b.remark !== "string") {
      return { ok: false, error: "备注必须是字符串" };
    }
    if (b.remark && b.remark.length > REMARK_MAX) {
      return { ok: false, error: `备注不能超过 ${REMARK_MAX} 字` };
    }
    value.remark = b.remark?.trim() || undefined;
  }

  // 扩展参数：可空字符串
  if (b.ext !== undefined) {
    const raw = b.ext;
    if (raw !== null && typeof raw !== "string") {
      return { ok: false, error: "扩展参数必须是字符串或 null" };
    }
    if (typeof raw === "string" && raw.length > EXT_MAX) {
      return { ok: false, error: `扩展参数不能超过 ${EXT_MAX} 字` };
    }
    value.ext = raw === null ? null : (raw as string).trim() || null;
  }

  // 绑定的 Jar 包 id：正整数或 null（外键存在性由写路径校验）
  if (b.jarId !== undefined) {
    if (b.jarId !== null && !(Number.isInteger(b.jarId) && (b.jarId as number) > 0)) {
      return { ok: false, error: "jarId 必须是正整数或 null" };
    }
    value.jarId = b.jarId as number | null;
  }

  if (b.spiderType !== undefined) {
    if (b.spiderType !== null && !SPIDER_TYPES.includes(b.spiderType as SpiderType)) {
      return { ok: false, error: `爬虫类型必须是 ${SPIDER_TYPES.join("/")} 之一或 null` };
    }
    value.spiderType = b.spiderType as SpiderType | null;
  }

  if (b.siteId !== undefined) {
    if (b.siteId === null) {
      value.siteId = null;
    } else {
      const siteId = Number(b.siteId);
      if (!Number.isInteger(siteId) || siteId <= 0) {
        return { ok: false, error: "所属站点 id 必须是正整数或 null" };
      }
      value.siteId = siteId;
    }
  }

  return { ok: true, value };
}

const SORTABLE = {
  name: sites.name,
  type: sites.type,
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

  /**
   * 接口的 host：js/python 脚本型爬虫抓脚本解析资源站地址；其余类型从接口 url 取域名。
   * 脚本抓取失败时回退到接口 url，不阻断保存。
   */
  async function resolveInterfaceHost(
    type: SiteType,
    url: string,
    spiderType: SpiderType | null,
  ): Promise<string | null> {
    if (
      type === 3 &&
      (spiderType === "js" || spiderType === "python") &&
      /^https?:\/\//i.test(url)
    ) {
      try {
        const { meta } = await loadRuleText(url, fetchFn, spiderType);
        return cleanHost(meta.host) ?? extractHost(url);
      } catch {
        return extractHost(url);
      }
    }
    return extractHost(url);
  }

  /** 按 host 查找所属真实站点；未命中返回 null（导入时的建站由导入流程负责） */
  async function findSiteIdByHost(host: string | null): Promise<number | null> {
    if (!host) return null;
    const [row] = await db
      .select({ id: resourceSites.id })
      .from(resourceSites)
      .where(eq(resourceSites.host, host));
    return row?.id ?? null;
  }

  /** 显式指定的 siteId 必须存在；返回 null 表示合法，否则返回错误文案 */
  async function validateSiteId(siteId: number): Promise<string | null> {
    const [row] = await db
      .select({ id: resourceSites.id })
      .from(resourceSites)
      .where(eq(resourceSites.id, siteId));
    return row ? null : "所属站点不存在";
  }

  /** 站点 id → 名称映射（接口列表展示所属站点） */
  async function siteNames(): Promise<Map<number, string>> {
    const rows = await db.select({ id: resourceSites.id, name: resourceSites.name }).from(resourceSites);
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  // 列表：筛选（search/type/spiderType）+ 排序（sort/order）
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
    const sortKey = (q.sort ?? "createdAt") as keyof typeof SORTABLE;
    if (!(sortKey in SORTABLE)) return c.json({ error: "sort 字段非法" }, 400);
    const order = q.order === "asc" ? asc : desc;

    let rows = await db
      .select()
      .from(sites)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(order(SORTABLE[sortKey]));

    const names = await siteNames();
    return c.json({
      items: rows.map((row) => toDto(row, null, row.siteId ? (names.get(row.siteId) ?? null) : null)),
    });
  });

  router.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const v = validateSiteInput(body);
    if (!v.ok) return c.json({ error: v.error }, 400);
    const type = v.value.type!;
    const url = v.value.url!;
    const spiderType = resolveSpiderType(type, url, v.value.spiderType, null, true);
    const host = await resolveInterfaceHost(type, url, spiderType);

    let siteId: number | null;
    if (v.value.siteId !== undefined) {
      if (v.value.siteId !== null) {
        const error = await validateSiteId(v.value.siteId);
        if (error) return c.json({ error }, 400);
      }
      siteId = v.value.siteId;
    } else {
      siteId = await findSiteIdByHost(host);
    }
    if (v.value.jarId != null) {
      const [jar] = await db.select().from(spiderJars).where(eq(spiderJars.id, v.value.jarId));
      if (!jar) return c.json({ error: "指定的 Jar 包不存在" }, 400);
    }

    const [row] = await db
      .insert(sites)
      .values({
        name: v.value.name!,
        type,
        url,
        siteId,
        remark: v.value.remark ?? null,
        ext: v.value.ext ?? null,
        jarId: v.value.jarId ?? null,
        spiderType,
        host,
      })
      .returning();
    const names = await siteNames();
    return c.json(toDto(row!, null, siteId ? (names.get(siteId) ?? null) : null), 201);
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
    const { spiderType, siteId, ...rest } = v.value;
    const effectiveType = (v.value.type ?? current.type) as SiteType;
    const effectiveUrl = v.value.url ?? current.url;
    const urlChanged = v.value.url !== undefined && v.value.url !== current.url;
    const typeChanged = v.value.type !== undefined && v.value.type !== current.type;
    const spiderChanged =
      v.value.spiderType !== undefined && v.value.spiderType !== current.spiderType;
    const resolvedSpiderType = resolveSpiderType(
      effectiveType,
      effectiveUrl,
      spiderType,
      current.spiderType as SpiderType | null,
      urlChanged,
    );

    // 接入参数变化才重算 host 并自动归组；仅改备注等字段不打断手动关联
    const reconnect = urlChanged || typeChanged || spiderChanged;
    const host = reconnect
      ? await resolveInterfaceHost(effectiveType, effectiveUrl, resolvedSpiderType)
      : current.host;
    let resolvedSiteId: number | null;
    if (siteId !== undefined) {
      if (siteId !== null) {
        const err = await validateSiteId(siteId);
        if (err) return c.json({ error: err }, 400);
      }
      resolvedSiteId = siteId;
    } else {
      resolvedSiteId = reconnect ? await findSiteIdByHost(host) : current.siteId;
    }
    if (v.value.jarId != null) {
      const [jar] = await db.select().from(spiderJars).where(eq(spiderJars.id, v.value.jarId));
      if (!jar) return c.json({ error: "指定的 Jar 包不存在" }, 400);
    }

    const [row] = await db
      .update(sites)
      .set({
        ...rest,
        spiderType: resolvedSpiderType,
        remark: v.value.remark ?? null,
        host,
        siteId: resolvedSiteId,
        updatedAt: new Date(),
      })
      .where(eq(sites.id, id))
      .returning();
    if (!row) return c.json({ error: "站点不存在" }, 404);
    const names = await siteNames();
    return c.json(toDto(row, null, resolvedSiteId ? (names.get(resolvedSiteId) ?? null) : null));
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

  // 批量删除：级联清理方案成员（检测记录已归属真实站点）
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

    const [existingSiteUrls, existingParseUrls, existingGroupNames, existingSpiderUrls, existingLiveUrls] =
      await Promise.all([
        db.select({ url: sites.url }).from(sites),
        db.select({ url: parses.url }).from(parses),
        db.select({ name: liveGroups.name }).from(liveGroups),
        db.select({ url: spiderJars.url }).from(spiderJars),
        db.select({ url: externalLiveSources.url }).from(externalLiveSources),
      ]);
    const siteUrls = new Set(existingSiteUrls.map((r) => r.url));
    const parseUrls = new Set(existingParseUrls.map((r) => r.url));
    const groupNames = new Set(existingGroupNames.map((r) => r.name));
    const spiderUrls = new Set(existingSpiderUrls.map((r) => r.url));
    const liveSourceUrls = new Set(existingLiveUrls.map((r) => r.url));

    // 按解析出的 host 命中真实站点：未命中保持未关联（预览只读，建站发生在导入执行时）
    const resourceSiteRows = await db
      .select({ id: resourceSites.id, name: resourceSites.name, host: resourceSites.host })
      .from(resourceSites);
    const resourceSiteByHost = new Map(resourceSiteRows.map((r) => [r.host, r]));
    return c.json({
      sites: parsed.sites.map((s) => {
        const matched = s.host ? resourceSiteByHost.get(s.host.toLowerCase()) : undefined;
        return {
          ...s,
          existing: siteUrls.has(s.api),
          siteId: matched?.id ?? null,
          siteName: matched?.name ?? null,
        };
      }),
      lives: parsed.lives.map((l) => ({ ...l, sourceExists: liveSourceUrls.has(l.url) })),
      builtinLiveGroups: parsed.builtinLiveGroups.map((g) => ({
        ...g,
        groupExists: groupNames.has(joinGroupName(g.name, g.password)),
      })),
      parses: parsed.parses.map((p) => ({ ...p, existing: parseUrls.has(p.url) })),
      spiders: parsed.spiders.map((s) => ({ ...s, existing: spiderUrls.has(s.url) })),
      warnings: parsed.warnings,
      via: fetched.via,
      // 配置原文：供解析结果页的可折叠 JSON 区块展示
      text: fetched.text,
    });
  });

  // 执行导入：创建选中条目（关联站点自动检测一次，type 3 无法探测则保持未知）
  // 站点接口按地址判重：地址一致直接跳过，不覆盖
  // 站点接口按目标站 host 关联资源站点，host 不存在则以 host 为身份与展示名新建
  // 解析器/Jar 包可带 overwrite: true —— 地址命中库内时覆盖更新
  // 直播：内置格式直接建组/频道；外部订阅条目落成 url 唯一的外部直播源
  router.post("/import", async (c) => {
    const body = await c.req
      .json<{
        sites?: unknown;
        lives?: unknown;
        builtinLiveGroups?: unknown;
        parses?: unknown;
        spiders?: unknown;
      }>()
      .catch(() => null);
    if (!body) {
      return c.json({ error: "请提供要导入的条目列表" }, 400);
    }
    const rawSites = Array.isArray(body.sites) ? body.sites : [];
    const rawLives = Array.isArray(body.lives) ? body.lives : [];
    const rawBuiltinGroups = Array.isArray(body.builtinLiveGroups) ? body.builtinLiveGroups : [];
    const rawParses = Array.isArray(body.parses) ? body.parses : [];
    const rawSpiders = Array.isArray(body.spiders) ? body.spiders : [];
    if (
      rawSites.length === 0 &&
      rawLives.length === 0 &&
      rawBuiltinGroups.length === 0 &&
      rawParses.length === 0 &&
      rawSpiders.length === 0
    ) {
      return c.json({ error: "未选择任何条目" }, 400);
    }

    const skipped: string[] = [];

    /* ---------------- 站点接口 ---------------- */
    const existingUrls = await db.select({ url: sites.url }).from(sites);
    const existingByUrl = new Set(existingUrls.map((r) => r.url));
    const toImport: ParsedSiteEntry[] = [];
    const seenBatch = new Set<string>(); // 批内去重：同一 api 只处理一次
    // Java 接口的绑定信息由预览带出；服务端重新推断 spiderType，只复核绑定 url 合法性
    function bindingFromRaw(
      raw: Record<string, unknown>,
      spiderType: SpiderType | null,
    ): ParsedSiteEntry["jarBinding"] {
      if (spiderType !== "java") return null;
      const value = raw.jarBinding;
      if (!value || typeof value !== "object") return null;
      const b = value as { url?: unknown; md5?: unknown; suffix?: unknown; source?: unknown };
      const url = typeof b.url === "string" ? b.url.trim() : "";
      if (!/^https?:\/\/.+/i.test(url) || url.length > JAR_MAX) return null;
      return {
        url,
        md5: typeof b.md5 === "string" && b.md5.trim() ? b.md5.trim() : null,
        suffix: typeof b.suffix === "string" ? b.suffix : "",
        source: b.source === "global" ? "global" : "site",
      };
    }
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
      const inferredType = type === 3 ? inferSpiderType(api) : null;
      const binding = bindingFromRaw(raw, inferredType);
      if (inferredType === "java" && !binding) {
        skipped.push(`${name}：Java 接口未绑定 Jar 包，已跳过`);
        continue;
      }
      // 接口以地址为身份：地址一致直接跳过，不覆盖手动整理成果
      if (existingByUrl.has(api)) {
        skipped.push(`${name}：接口地址已存在`);
        continue;
      }
      toImport.push({
        name,
        type,
        api,
        // js 爬虫源沿用预览解析出的 host；其余爬虫类型跳过，常规站点取 api 域名
        host: type === 3 ? cleanHost(raw.host) : extractHost(api),
        ext: typeof raw.ext === "string" ? raw.ext : undefined,
        jarBinding: binding,
      });
    }

    /* ---------------- Jar 包：先导入，供 Java 站点接口绑定时复用 ---------------- */
    const SPIDER_URL_MAX = 500;
    const jarIdByUrl = new Map(
      (await db.select({ id: spiderJars.id, url: spiderJars.url }).from(spiderJars)).map(
        (r) => [r.url, r.id],
      ),
    );
    const seenSpiderBatch = new Set<string>();
    let spidersImported = 0;
    let spidersUpdated = 0;
    for (const raw of rawSpiders as Array<Record<string, unknown>>) {
      const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null;
      const url = typeof raw.url === "string" && raw.url.trim() ? raw.url.trim() : null;
      if (!name || !url || url.length > SPIDER_URL_MAX || !/^https?:\/\/.+/i.test(url)) {
        skipped.push(`${name ?? url ?? "未知 Jar 包条目"}：Jar 包数据不完整`);
        continue;
      }
      if (seenSpiderBatch.has(url)) {
        skipped.push(`${name}：批内重复`);
        continue;
      }
      seenSpiderBatch.add(url);
      // 兼容旧预览直接传带后缀的地址：入库前统一拆成干净 url + md5 + suffix
      const split = parseJarAddress(url);
      const cleanUrl = split.url;
      const md5 = typeof raw.md5 === "string" && raw.md5.trim() ? raw.md5.trim() : split.md5;
      const suffix = typeof raw.suffix === "string" ? raw.suffix : split.suffix;
      const existingId = jarIdByUrl.get(cleanUrl);
      if (existingId !== undefined) {
        if (raw.overwrite === true) {
          await db
            .update(spiderJars)
            .set({ name, md5, urlSuffix: suffix })
            .where(eq(spiderJars.id, existingId));
          spidersUpdated++;
        } else {
          skipped.push(`${name}：Jar 包地址已存在`);
        }
        continue;
      }
      const [created] = await db
        .insert(spiderJars)
        .values({ name, url: cleanUrl, md5, urlSuffix: suffix })
        .returning();
      jarIdByUrl.set(cleanUrl, created!.id);
      spidersImported++;
    }

    const inserted: SiteRow[] = [];
    const siteIdByHost = new Map(
      (await db.select({ id: resourceSites.id, host: resourceSites.host }).from(resourceSites)).map(
        (r) => [r.host, r.id],
      ),
    );
    // 接口绑定时按干净 URL 复用已有 Jar 包，未命中则自动建包
    async function ensureJarId(
      binding: NonNullable<ParsedSiteEntry["jarBinding"]>,
      fallbackName: string,
    ): Promise<number> {
      const existing = jarIdByUrl.get(binding.url);
      if (existing !== undefined) return existing;
      const name = binding.url.split("?")[0]!.split("/").filter(Boolean).pop() || fallbackName;
      const [created] = await db
        .insert(spiderJars)
        .values({ name, url: binding.url, md5: binding.md5, urlSuffix: binding.suffix })
        .returning();
      jarIdByUrl.set(binding.url, created!.id);
      return created!.id;
    }
    for (const entry of toImport) {
      // 按目标站 host 关联资源站点：库中无则新建（host 即身份与展示名），同批同 host 只建一次
      let siteId: number | null = null;
      if (entry.host) {
        const key = entry.host.toLowerCase();
        siteId = siteIdByHost.get(key) ?? null;
        if (siteId === null) {
          const [created] = await db
            .insert(resourceSites)
            .values({ host: key, name: key })
            .returning();
          siteId = created!.id;
          siteIdByHost.set(key, siteId);
        }
      }
      const [row] = await db
        .insert(sites)
        .values({
          name: entry.name,
          type: entry.type,
          url: entry.api,
          siteId,
          remark: "导入",
          // 导入执行以服务端推断为准，不信任预览 payload
          spiderType: entry.type === 3 ? inferSpiderType(entry.api) : null,
          host: entry.host,
          ext: entry.ext ?? null,
          jarId: entry.jarBinding ? await ensureJarId(entry.jarBinding, entry.name) : null,
        })
        .returning();
      inserted.push(row!);
    }

    /* ---------------- 直播：内置直导 + 外部订阅落成实体 ---------------- */
    const LIVENESS_NAME_MAX = 50;
    const LIVE_URL_MAX = 500;
    let livesImported = 0;

    // 内置格式：直接建频道组/频道（同名归并、同名频道合并线路）
    if (rawBuiltinGroups.length) {
      const groups = rawBuiltinGroups.flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const g = raw as { name?: unknown; password?: unknown; channels?: unknown };
        if (typeof g.name !== "string" || !g.name.trim() || !Array.isArray(g.channels)) return [];
        const channels = g.channels.flatMap((rawCh) => {
          if (!rawCh || typeof rawCh !== "object") return [];
          const ch = rawCh as { name?: unknown; urls?: unknown };
          const urls = normalizeLiveLines(ch.urls);
          if (typeof ch.name !== "string" || !ch.name.trim() || urls.length === 0) return [];
          return [{ name: ch.name.trim(), urls }];
        });
        if (channels.length === 0) return [];
        return [
          {
            name: g.name.trim(),
            ...(typeof g.password === "string" && g.password.trim()
              ? { password: g.password.trim() }
              : {}),
            channels,
          },
        ];
      });
      if (groups.length) await importParsedGroups(db, groups);
    }

    // 外部订阅格式：url 唯一，重复导入即更新，不再直接建组/频道
    for (const raw of rawLives as Array<Record<string, unknown>>) {
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      const url = typeof raw.url === "string" ? raw.url.trim() : "";
      if (!name || name.length > LIVENESS_NAME_MAX || !url || url.length > LIVE_URL_MAX) {
        skipped.push(`${name || "未知直播条目"}：直播数据不完整`);
        continue;
      }
      await upsertExternalLiveSource(db, {
        name,
        url,
        ...(typeof raw.type === "string" ? { type: raw.type } : {}),
        ...(typeof raw.epg === "string" ? { epg: raw.epg } : {}),
        ...(typeof raw.playerType === "number" ? { playerType: raw.playerType } : {}),
      });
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

    // 导入后只检测关联的真实站点（接口自身不参与检测）；同一站点只探一次
    const siteCheckCache = new Map<number, { ok: boolean; reason?: string }>();
    const checkResults = await Promise.all(
      inserted.map(async (site) => {
        if (site.siteId === null) {
          return { name: site.name, ok: null as boolean | null, reason: "接口未关联站点" };
        }
        let result = siteCheckCache.get(site.siteId);
        if (!result) {
          const [resourceSite] = await db
            .select()
            .from(resourceSites)
            .where(eq(resourceSites.id, site.siteId));
          if (!resourceSite) {
            return { name: site.name, ok: null as boolean | null, reason: "站点不存在" };
          }
          const checked = await checkHostConnectivity(resourceSite.host, fetchFn);
          await db.insert(healthChecks).values({
            siteId: resourceSite.id,
            ok: checked.ok,
            latencyMs: checked.latencyMs,
            reason: checked.reason ?? null,
          });
          await db
            .update(resourceSites)
            .set({ healthStatus: checked.ok ? "ok" : "failed", updatedAt: new Date() })
            .where(eq(resourceSites.id, resourceSite.id));
          result = { ok: checked.ok, reason: checked.reason };
          siteCheckCache.set(site.siteId, result);
        }
        return { name: site.name, ok: result.ok, reason: result.reason };
      }),
    );

    return c.json({
      imported: inserted.length,
      updated: 0,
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
