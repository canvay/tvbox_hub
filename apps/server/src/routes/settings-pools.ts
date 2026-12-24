import { Hono } from "hono";
import { asc, eq, ne, and, inArray } from "drizzle-orm";
import {
  parseJarAddress,
  type HealthStatus,
  type JarInterfacesResponse,
  type ListingStatus,
  type SettingsPoolsResponse,
  type SpiderJarCheckResult,
  type SpiderType,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import {
  flagItems,
  profileFlags,
  profiles,
  resourceSites,
  sites,
  spiderJars,
  wallpapers,
} from "../db/schema.js";
import { TVBOX_UA } from "../user-agent.js";

const NAME_MAX = 50;
const VALUE_MAX = 50;
const URL_MAX = 500;
const BATCH_MAX = 100;
const CHECK_TIMEOUT_MS = 8000;

/** 爬虫包地址探测：GET 地址，2xx 即可达；不下载响应体（避免整包传输） */
async function probeJarAddress(url: string, fetchFn: typeof fetch): Promise<SpiderJarCheckResult> {
  const started = Date.now();
  try {
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      headers: { "User-Agent": TVBOX_UA },
      redirect: "follow",
    });
    const latencyMs = Date.now() - started;
    // 只看能否请求到资源，不消费响应体；显式取消以中断下载
    await res.body?.cancel().catch(() => {});
    return res.ok
      ? { ok: true, latencyMs, reason: null }
      : { ok: false, latencyMs, reason: `HTTP ${res.status}` };
  } catch (err) {
    const name = (err as { name?: string }).name;
    const reason =
      name === "TimeoutError" || name === "AbortError"
        ? `超时(${CHECK_TIMEOUT_MS / 1000}s)`
        : String((err as Error).message ?? err).slice(0, 100);
    return { ok: false, latencyMs: Date.now() - started, reason };
  }
}

/** 探测并把结果写入健康状态；单条检测与批量检测共用，保证行为一致 */
async function checkJarAndPersist(
  db: AppDatabase["db"],
  id: number,
  url: string,
  fetchFn: typeof fetch,
): Promise<SpiderJarCheckResult> {
  const result = await probeJarAddress(url, fetchFn);
  await db
    .update(spiderJars)
    .set({
      healthStatus: result.ok ? "ok" : "failed",
      lastCheckLatencyMs: result.latencyMs,
      lastCheckReason: result.reason,
      lastCheckedAt: new Date(),
    })
    .where(eq(spiderJars.id, id));
  return result;
}

/** 从 { ids: number[] } 解析出批量删除 id；非法返回 null */
function parseBatchIds(body: unknown): number[] | null {
  const raw = (body as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(raw) || raw.length > BATCH_MAX) return null;
  const ids = raw.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return [...new Set(ids)];
}

/** 只接受明确的 http(s) 绝对地址（TVBox 客户端需要可直接访问的 URL） */
function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function parseFlagValue(raw: unknown): { value?: string; error?: string } {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return { error: "flag 值不能为空" };
  if (value.length > VALUE_MAX) return { error: `flag 值不能超过 ${VALUE_MAX} 字` };
  if (/\s/.test(value)) return { error: "flag 值不能包含空白字符" };
  return { value };
}

function parseNamedUrl(
  body: { name?: unknown; url?: unknown } | null,
  labels: { name: string; url: string },
): { name?: string; url?: string; error?: string } {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!name) return { error: `${labels.name}不能为空` };
  if (name.length > NAME_MAX) return { error: `${labels.name}不能超过 ${NAME_MAX} 字` };
  if (!url) return { error: `${labels.url}不能为空` };
  if (url.length > URL_MAX) return { error: `${labels.url}不能超过 ${URL_MAX} 字` };
  if (!isHttpUrl(url)) return { error: `${labels.url}必须是 http(s):// 开头的 URL` };
  return { name, url };
}

/**
 * 设置项池管理路由（/api/settings-pools/*，受登录保护，票 16）：
 * - flags：字符串池（去重），方案按 value 多选
 * - wallpapers / spider-jars：名称+地址池，方案单选
 * 列表携带引用方案（profiles），供删除前提示；实际清理由外键完成
 * （flag_items → profile_flags 级联；wallpapers/spider_jars → profiles 置 null）。
 */
export function registerSettingsPoolRoutes(
  app: Hono,
  { db }: AppDatabase,
  { fetchFn = fetch }: { fetchFn?: typeof fetch } = {},
) {
  const router = new Hono();

  async function buildOverview(): Promise<SettingsPoolsResponse> {
    const [flagRows, wpRows, jarRows, siteJarRows, profileRows, flagRefRows] = await Promise.all([
      db.select().from(flagItems).orderBy(asc(flagItems.id)),
      db.select().from(wallpapers).orderBy(asc(wallpapers.id)),
      db.select().from(spiderJars).orderBy(asc(spiderJars.id)),
      // 接口数量：按 jarId 绑定统计
      db.select({ jarId: sites.jarId }).from(sites),
      db
        .select({
          id: profiles.id,
          name: profiles.name,
          wallpaperId: profiles.wallpaperId,
          spiderId: profiles.spiderId,
        })
        .from(profiles)
        .orderBy(asc(profiles.id)),
      db
        .select({
          flagItemId: profileFlags.flagItemId,
          profileId: profiles.id,
          profileName: profiles.name,
        })
        .from(profileFlags)
        .innerJoin(profiles, eq(profileFlags.profileId, profiles.id))
        .orderBy(asc(profileFlags.flagItemId), asc(profiles.id)),
    ]);

    const flagRefs = new Map<number, Array<{ id: number; name: string }>>();
    for (const ref of flagRefRows) {
      const list = flagRefs.get(ref.flagItemId) ?? [];
      list.push({ id: ref.profileId, name: ref.profileName });
      flagRefs.set(ref.flagItemId, list);
    }

    const interfaceCountById = new Map<number, number>();
    for (const row of siteJarRows) {
      if (row.jarId !== null) {
        interfaceCountById.set(row.jarId, (interfaceCountById.get(row.jarId) ?? 0) + 1);
      }
    }

    return {
      flags: flagRows.map((row) => ({
        id: row.id,
        value: row.value,
        profiles: flagRefs.get(row.id) ?? [],
      })),
      wallpapers: wpRows.map((row) => ({
        id: row.id,
        name: row.name,
        url: row.url,
        profiles: profileRows
          .filter((p) => p.wallpaperId === row.id)
          .map((p) => ({ id: p.id, name: p.name })),
      })),
      spiderJars: jarRows.map((row) => ({
        id: row.id,
        name: row.name,
        url: row.url,
        md5: row.md5,
        interfaceCount: interfaceCountById.get(row.id) ?? 0,
        healthStatus: row.healthStatus as HealthStatus,
        lastCheck: row.lastCheckedAt
          ? {
              ok: row.healthStatus === "ok",
              latencyMs: row.lastCheckLatencyMs,
              reason: row.lastCheckReason,
              checkedAt: row.lastCheckedAt.toISOString(),
            }
          : null,
        profiles: profileRows
          .filter((p) => p.spiderId === row.id)
          .map((p) => ({ id: p.id, name: p.name })),
      })),
    };
  }

  router.get("/", async (c) => c.json(await buildOverview()));

  /* ---------------- flags ---------------- */

  router.post("/flags", async (c) => {
    const body = await c.req.json<{ value?: unknown }>().catch(() => null);
    const parsed = parseFlagValue(body?.value);
    if (parsed.error) return c.json({ error: parsed.error }, 400);
    const [dupe] = await db.select().from(flagItems).where(eq(flagItems.value, parsed.value!));
    if (dupe) return c.json({ error: `flag "${parsed.value}" 已存在` }, 409);
    const [row] = await db.insert(flagItems).values({ value: parsed.value! }).returning();
    return c.json({ id: row!.id, value: row!.value, profiles: [] }, 201);
  });

  router.put("/flags/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 flag id" }, 400);
    const body = await c.req.json<{ value?: unknown }>().catch(() => null);
    const parsed = parseFlagValue(body?.value);
    if (parsed.error) return c.json({ error: parsed.error }, 400);
    const [dupe] = await db
      .select()
      .from(flagItems)
      .where(and(eq(flagItems.value, parsed.value!), ne(flagItems.id, id)));
    if (dupe) return c.json({ error: `flag "${parsed.value}" 已存在` }, 409);
    const [row] = await db
      .update(flagItems)
      .set({ value: parsed.value! })
      .where(eq(flagItems.id, id))
      .returning();
    if (!row) return c.json({ error: "flag 不存在" }, 404);
    return c.json({ id: row.id, value: row.value });
  });

  router.delete("/flags/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 flag id" }, 400);
    // profile_flags 引用随外键级联删除：引用方案自动不再包含该 flag
    const [row] = await db.delete(flagItems).where(eq(flagItems.id, id)).returning();
    if (!row) return c.json({ error: "flag 不存在" }, 404);
    return c.json({ ok: true });
  });

  /* ---------------- wallpapers ---------------- */

  router.post("/wallpapers", async (c) => {
    const body = await c.req.json<{ name?: unknown; url?: unknown }>().catch(() => null);
    const parsed = parseNamedUrl(body, { name: "壁纸名称", url: "壁纸地址" });
    if (parsed.error) return c.json({ error: parsed.error }, 400);
    const [row] = await db
      .insert(wallpapers)
      .values({ name: parsed.name!, url: parsed.url! })
      .returning();
    return c.json({ id: row!.id, name: row!.name, url: row!.url, profiles: [] }, 201);
  });

  router.put("/wallpapers/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的壁纸 id" }, 400);
    const body = await c.req.json<{ name?: unknown; url?: unknown }>().catch(() => null);
    const parsed = parseNamedUrl(body, { name: "壁纸名称", url: "壁纸地址" });
    if (parsed.error) return c.json({ error: parsed.error }, 400);
    const [row] = await db
      .update(wallpapers)
      .set({ name: parsed.name!, url: parsed.url! })
      .where(eq(wallpapers.id, id))
      .returning();
    if (!row) return c.json({ error: "壁纸不存在" }, 404);
    return c.json({ id: row.id, name: row.name, url: row.url });
  });

  router.delete("/wallpapers/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的壁纸 id" }, 400);
    // profiles.wallpaper_id 由外键置 null：引用方案回退为不设置
    const [row] = await db.delete(wallpapers).where(eq(wallpapers.id, id)).returning();
    if (!row) return c.json({ error: "壁纸不存在" }, 404);
    return c.json({ ok: true });
  });

  /* ---------------- spider-jars ---------------- */

  // 批量删除：外键置 null，引用方案回退为空、绑定接口解除绑定
  router.post("/spider-jars/batch/delete", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) {
      return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    }
    if (ids.length === 0) return c.json({ deleted: 0, missing: 0 });
    const rows = await db
      .delete(spiderJars)
      .where(inArray(spiderJars.id, ids))
      .returning({ id: spiderJars.id });
    return c.json({ deleted: rows.length, missing: ids.length - rows.length });
  });

  // 批量检测：并发探测地址是否可达并写入健康状态；不存在的 id 计入 missing
  router.post("/spider-jars/batch/check", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) {
      return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    }
    if (ids.length === 0) return c.json({ checked: 0, missing: 0, results: [] });
    const rows = await db.select().from(spiderJars).where(inArray(spiderJars.id, ids));
    const results = await Promise.all(
      rows.map((row) => checkJarAndPersist(db, row.id, row.url, fetchFn)),
    );
    return c.json({
      checked: results.length,
      missing: ids.length - rows.length,
      results,
    });
  });

  /** 查询绑定到某 Jar 包的 Java 站点接口，供方案编辑器选包后展开勾选 */
  router.get("/spider-jars/:id/interfaces", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的 spider id" }, 400);
    }
    const [jar] = await db.select().from(spiderJars).where(eq(spiderJars.id, id));
    if (!jar) return c.json({ error: "Spider 不存在" }, 404);
    const rows = await db
      .select({
        id: sites.id,
        name: sites.name,
        url: sites.url,
        siteId: sites.siteId,
        siteName: resourceSites.name,
        spiderType: sites.spiderType,
        listingStatus: sites.listingStatus,
      })
      .from(sites)
      .leftJoin(resourceSites, eq(sites.siteId, resourceSites.id))
      .where(and(eq(sites.jarId, id), eq(sites.spiderType, "java")))
      .orderBy(asc(sites.id));
    const body: JarInterfacesResponse = {
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        url: r.url,
        siteId: r.siteId,
        siteName: r.siteName,
        spiderType: (r.spiderType as SpiderType | null) ?? null,
        listingStatus: r.listingStatus as ListingStatus,
      })),
    };
    return c.json(body);
  });

  // 单条检测：GET 地址 2xx 即可达，即时返回并写入健康状态
  router.post("/spider-jars/:id/check", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 spider id" }, 400);
    const [row] = await db.select().from(spiderJars).where(eq(spiderJars.id, id));
    if (!row) return c.json({ error: "Spider 不存在" }, 404);
    return c.json(await checkJarAndPersist(db, id, row.url, fetchFn));
  });

  router.post("/spider-jars", async (c) => {
    const body = await c.req
      .json<{ name?: unknown; url?: unknown; md5?: unknown }>()
      .catch(() => null);
    const parsed = parseNamedUrl(body, { name: "Spider 名称", url: "Spider 地址" });
    if (parsed.error) return c.json({ error: parsed.error }, 400);
    const split = parseJarAddress(parsed.url!);
    // 表单 md5 留空时回退到地址后缀拆出的值，避免空串覆盖解析结果
    const explicitMd5 = typeof body?.md5 === "string" ? body.md5.trim() : "";
    const md5 = explicitMd5 || split.md5;
    const [dupe] = await db.select().from(spiderJars).where(eq(spiderJars.url, split.url));
    if (dupe) return c.json({ error: "Jar 包地址已存在" }, 409);
    const [row] = await db
      .insert(spiderJars)
      .values({ name: parsed.name!, url: split.url, md5, urlSuffix: split.suffix })
      .returning();
    return c.json(
      {
        id: row!.id,
        name: row!.name,
        url: row!.url,
        md5: row!.md5,
        interfaceCount: 0,
        profiles: [],
      },
      201,
    );
  });

  router.put("/spider-jars/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 spider id" }, 400);
    const body = await c.req
      .json<{ name?: unknown; url?: unknown; md5?: unknown }>()
      .catch(() => null);
    const parsed = parseNamedUrl(body, { name: "Spider 名称", url: "Spider 地址" });
    if (parsed.error) return c.json({ error: parsed.error }, 400);
    const split = parseJarAddress(parsed.url!);
    const [current] = await db.select().from(spiderJars).where(eq(spiderJars.id, id));
    if (!current) return c.json({ error: "Spider 不存在" }, 404);
    // 表单 md5 留空时回退到地址后缀拆出的值，避免空串覆盖解析结果
    const explicitMd5 = typeof body?.md5 === "string" ? body.md5.trim() : "";
    const md5 = explicitMd5 || split.md5;
    const [dupe] = await db
      .select()
      .from(spiderJars)
      .where(and(eq(spiderJars.url, split.url), ne(spiderJars.id, id)));
    if (dupe) return c.json({ error: "Jar 包地址已存在" }, 409);
    // 地址变了，旧的检测结果作废；仅改名或改 md5 时保留
    const resetHealth = current.url !== split.url;
    const [row] = await db
      .update(spiderJars)
      .set({
        name: parsed.name!,
        url: split.url,
        md5,
        urlSuffix: split.suffix,
        ...(resetHealth
          ? {
              healthStatus: "unknown",
              lastCheckLatencyMs: null,
              lastCheckReason: null,
              lastCheckedAt: null,
            }
          : {}),
      })
      .where(eq(spiderJars.id, id))
      .returning();
    if (!row) return c.json({ error: "Spider 不存在" }, 404);
    return c.json({ id: row.id, name: row.name, url: row.url, md5: row.md5 });
  });

  router.delete("/spider-jars/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 spider id" }, 400);
    // profiles.spider_id 由外键置 null：引用方案回退为不设置
    const [row] = await db.delete(spiderJars).where(eq(spiderJars.id, id)).returning();
    if (!row) return c.json({ error: "Spider 不存在" }, 404);
    return c.json({ ok: true });
  });

  app.route("/api/settings-pools", router);
}
