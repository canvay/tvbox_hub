import { Hono } from "hono";
import { asc, eq, inArray } from "drizzle-orm";
import {
  detectExternalLiveCategory,
  normalizeLiveLines,
  parseLiveFile,
  type ExternalLiveCategory,
  type ExternalLiveSource,
  type HealthStatus,
  type ParsedLiveEntry,
  type ParsedLiveGroup,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { externalLiveSources } from "../db/schema.js";
import { fetchConfigText } from "../config-fetch.js";
import { importParsedGroups } from "./lives.js";
import { TVBOX_UA } from "../user-agent.js";
import {
  importedSource,
  resolveSourceForCreate,
  resolveSourceInput,
  sourceSet,
  sourceToDto,
  type SourceColumns,
} from "../source.js";

const CHECK_TIMEOUT_MS = 8000;
const BATCH_MAX = 100;

/** 连通性探测：GET 订阅地址，2xx 即连通；不解析内容、不改写快照（结果由路由层写入健康状态） */
async function probeConnectivity(
  url: string,
  fetchFn: typeof fetch,
): Promise<{ ok: boolean; latencyMs: number; reason: string | null }> {
  const started = Date.now();
  try {
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      headers: { "User-Agent": TVBOX_UA },
      redirect: "follow",
    });
    const latencyMs = Date.now() - started;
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

/** 批量端点入参：正整数 id 数组，去重、单次上限 BATCH_MAX */
function parseBatchIds(body: unknown): number[] | null {
  const raw = (body as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(raw) || raw.length > BATCH_MAX) return null;
  const ids = raw.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return [...new Set(ids)];
}

/** 探测并把结果写入健康状态；单条检测与批量检测共用，保证行为一致 */
async function checkAndPersist(
  db: AppDatabase["db"],
  id: number,
  url: string,
  fetchFn: typeof fetch,
): Promise<{ ok: boolean; latencyMs: number; reason: string | null }> {
  const result = await probeConnectivity(url, fetchFn);
  await db
    .update(externalLiveSources)
    .set({
      healthStatus: result.ok ? "ok" : "failed",
      lastCheckLatencyMs: result.latencyMs,
      lastCheckReason: result.reason,
      lastCheckedAt: new Date(),
    })
    .where(eq(externalLiveSources.id, id));
  return result;
}

function toDto(row: typeof externalLiveSources.$inferSelect): ExternalLiveSource {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    ...(row.type ? { type: row.type } : {}),
    ...(row.epg ? { epg: row.epg } : {}),
    ...(row.playerType != null ? { playerType: row.playerType } : {}),
    ...(row.category ? { category: row.category as ExternalLiveCategory } : {}),
    hasSnapshot: row.lastContent !== null,
    ...(row.lastFetchVia ? { via: row.lastFetchVia } : {}),
    ...(row.lastFetchedAt ? { fetchedAt: row.lastFetchedAt.toISOString() } : {}),
    healthStatus: row.healthStatus as HealthStatus,
    lastCheck: row.lastCheckedAt
      ? {
          ok: row.healthStatus === "ok",
          latencyMs: row.lastCheckLatencyMs,
          reason: row.lastCheckReason,
          checkedAt: row.lastCheckedAt.toISOString(),
        }
      : null,
    source: sourceToDto(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** 抓取订阅地址并把内容/来源/时间/格式分类落到记录；首次添加与显式重新拉取共用 */
async function refreshSnapshot(
  db: AppDatabase["db"],
  id: number,
  url: string,
  fetchFn: typeof fetch,
): Promise<{ text: string; via: string; fetchedAt: string; category: ExternalLiveCategory }> {
  const fetched = await fetchConfigText(url, fetchFn);
  const now = new Date();
  const category = detectExternalLiveCategory(fetched.text);
  await db
    .update(externalLiveSources)
    .set({
      lastContent: fetched.text,
      lastFetchVia: fetched.via,
      lastFetchedAt: now,
      category,
      updatedAt: now,
    })
    .where(eq(externalLiveSources.id, id));
  return { text: fetched.text, via: fetched.via, fetchedAt: now.toISOString(), category };
}

/**
 * 外部订阅条目落库：站点地址（url）精确字符串唯一。
 * 命中已有地址时跳过、不覆盖任何属性与来源，并返回已有条目供导入反馈定位。
 */
export async function importExternalLiveSource(
  db: AppDatabase["db"],
  entry: ParsedLiveEntry,
  source: SourceColumns,
): Promise<{
  id: number;
  created: boolean;
  duplicate?: { existingName: string; existingId: number };
}> {
  const [existing] = await db
    .select({ id: externalLiveSources.id, name: externalLiveSources.name })
    .from(externalLiveSources)
    .where(eq(externalLiveSources.url, entry.url));
  if (existing) {
    return {
      id: existing.id,
      created: false,
      duplicate: { existingName: existing.name, existingId: existing.id },
    };
  }
  const [row] = await db
    .insert(externalLiveSources)
    .values({
      name: entry.name,
      url: entry.url,
      type: entry.type ?? null,
      epg: entry.epg ?? null,
      playerType: entry.playerType ?? null,
      ...sourceSet(source),
      updatedAt: new Date(),
    })
    .returning();
  return { id: row!.id, created: true };
}

/**
 * 外部直播源路由（/api/external-live-sources/*，受登录保护）：
 * CRUD + 批量检测/删除 + 显式「重新拉取」+ 只读快照解析 + 勾选导入频道。
 * 查看与解析只读 lastContent、不联网；抓取仅发生在首次添加（POST /）与显式重新拉取（POST /:id/raw）。
 */
export function registerExternalLiveSourceRoutes(
  app: Hono,
  { db }: AppDatabase,
  { fetchFn = fetch }: { fetchFn?: typeof fetch } = {},
) {
  const router = new Hono();

  router.get("/", async (c) => {
    const rows = await db.select().from(externalLiveSources).orderBy(asc(externalLiveSources.id));
    return c.json({ items: rows.map(toDto) });
  });

  // 批量端点须注册在 /:id/* 之前，否则 POST /batch/check 会被 /:id/check 抢先匹配
  router.post("/batch/delete", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    if (!ids.length) return c.json({ deleted: 0, missing: 0 });
    const rows = await db
      .delete(externalLiveSources)
      .where(inArray(externalLiveSources.id, ids))
      .returning({ id: externalLiveSources.id });
    return c.json({ deleted: rows.length, missing: ids.length - rows.length });
  });

  router.post("/batch/check", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    if (!ids.length) return c.json({ checked: 0, missing: 0, results: [] });
    const rows = await db
      .select()
      .from(externalLiveSources)
      .where(inArray(externalLiveSources.id, ids));
    const results = await Promise.all(
      rows.map((row) => checkAndPersist(db, row.id, row.url, fetchFn)),
    );
    return c.json({
      checked: results.length,
      missing: ids.length - rows.length,
      results,
    });
  });

  router.post("/", async (c) => {
    const body = await c.req
      .json<{ name?: string; url?: string; epg?: string; playerType?: number; source?: unknown }>()
      .catch(() => null);
    const name = body?.name?.trim();
    const url = body?.url?.trim();
    if (!name) return c.json({ error: "名称不能为空" }, 400);
    if (!url || !/^https?:\/\//i.test(url))
      return c.json({ error: "请填写 http(s) 订阅地址" }, 400);
    const [dupe] = await db
      .select()
      .from(externalLiveSources)
      .where(eq(externalLiveSources.url, url));
    if (dupe) return c.json({ error: "该订阅地址已存在" }, 409);
    const source = await resolveSourceForCreate(db, body?.source);
    if (!source.ok) return c.json({ error: source.error }, 400);
    const [row] = await db
      .insert(externalLiveSources)
      .values({
        name,
        url,
        type: "0",
        epg: body?.epg?.trim() || null,
        playerType: body?.playerType ?? null,
        // 不带来源时记为手动添加；外部直播源只记来源，不设上架 / 下架
        ...sourceSet(source.value),
      })
      .returning();
    // 首次添加自动抓取一次并识别格式；失败仍保留记录，后续可显式「重新拉取」补抓
    try {
      await refreshSnapshot(db, row!.id, url, fetchFn);
    } catch {
      // 抓取失败不影响创建：记录保持无快照、无分类
    }
    const [fresh] = await db
      .select()
      .from(externalLiveSources)
      .where(eq(externalLiveSources.id, row!.id));
    return c.json(toDto(fresh!), 201);
  });

  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [current] = await db
      .select()
      .from(externalLiveSources)
      .where(eq(externalLiveSources.id, id));
    if (!current) return c.json({ error: "外部直播源不存在" }, 404);
    const body = await c.req
      .json<{
        name?: string;
        type?: string | null;
        epg?: string | null;
        playerType?: number | null;
        /** 来源：可改为手动添加、某个外部源，或清空；省略表示不改动 */
        source?: unknown;
      }>()
      .catch(() => null);
    const patch: Partial<typeof externalLiveSources.$inferInsert> & { updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (body?.name !== undefined) {
      if (!body.name.trim()) return c.json({ error: "名称不能为空" }, 400);
      patch.name = body.name.trim();
    }
    if (body?.type !== undefined) patch.type = body.type?.trim() || null;
    if (body?.epg !== undefined) patch.epg = body.epg?.trim() || null;
    if (body?.playerType !== undefined) patch.playerType = body.playerType ?? null;
    if (body?.source !== undefined) {
      const source = await resolveSourceInput(db, body.source);
      if (!source.ok) return c.json({ error: source.error }, 400);
      Object.assign(patch, sourceSet(source.value));
    }
    const [row] = await db
      .update(externalLiveSources)
      .set(patch)
      .where(eq(externalLiveSources.id, id))
      .returning();
    return c.json(toDto(row!));
  });

  router.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [row] = await db
      .delete(externalLiveSources)
      .where(eq(externalLiveSources.id, id))
      .returning();
    if (!row) return c.json({ error: "外部直播源不存在" }, 404);
    return c.json({ ok: true });
  });

  // 读取最近快照原文（只读、不联网）；详情页面据此展示首次添加或重新拉取存下的内容
  router.get("/:id/raw", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db
      .select()
      .from(externalLiveSources)
      .where(eq(externalLiveSources.id, id));
    if (!record) return c.json({ error: "外部直播源不存在" }, 404);
    return c.json({ text: record.lastContent });
  });

  // 显式重新拉取：覆盖最近快照；失败保留旧内容
  router.post("/:id/raw", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db
      .select()
      .from(externalLiveSources)
      .where(eq(externalLiveSources.id, id));
    if (!record) return c.json({ error: "外部直播源不存在" }, 404);
    try {
      return c.json(await refreshSnapshot(db, id, record.url, fetchFn));
    } catch (err) {
      return c.json({ error: `抓取失败：${String((err as Error).message ?? err)}` }, 502);
    }
  });

  // 连通性探测：GET 订阅地址判 2xx，即时返回并写入健康状态；不解析内容、不改写快照
  router.post("/:id/check", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db
      .select()
      .from(externalLiveSources)
      .where(eq(externalLiveSources.id, id));
    if (!record) return c.json({ error: "外部直播源不存在" }, 404);
    return c.json(await checkAndPersist(db, id, record.url, fetchFn));
  });

  // 只读快照解析（TXT / M3U 自动识别），不联网
  router.get("/:id/parsed", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db
      .select()
      .from(externalLiveSources)
      .where(eq(externalLiveSources.id, id));
    if (!record) return c.json({ error: "外部直播源不存在" }, 404);
    if (record.lastContent === null) {
      return c.json({ error: "还没有快照，请先重新拉取" }, 422);
    }
    const { groups, warnings } = parseLiveFile(record.lastContent);
    return c.json({
      groups,
      warnings,
      via: record.lastFetchVia ?? null,
      fetchedAt: record.lastFetchedAt ? record.lastFetchedAt.toISOString() : null,
    });
  });

  // 勾选导入：只导入提交的组/频道，按同名归并、同名频道合并线路
  router.post("/:id/import", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db
      .select()
      .from(externalLiveSources)
      .where(eq(externalLiveSources.id, id));
    if (!record) return c.json({ error: "外部直播源不存在" }, 404);
    const body = await c.req.json<{ groups?: unknown }>().catch(() => null);
    if (!Array.isArray(body?.groups) || body.groups.length === 0) {
      return c.json({ error: "请至少选择一个频道组" }, 400);
    }
    const groups: ParsedLiveGroup[] = [];
    for (const raw of body.groups) {
      if (!raw || typeof raw !== "object") continue;
      const g = raw as { name?: unknown; password?: unknown; channels?: unknown };
      if (typeof g.name !== "string" || !g.name.trim()) continue;
      const channels = Array.isArray(g.channels)
        ? g.channels.flatMap((rawCh) => {
            if (!rawCh || typeof rawCh !== "object") return [];
            const ch = rawCh as { name?: unknown; urls?: unknown };
            if (typeof ch.name !== "string" || !ch.name.trim()) return [];
            const urls = normalizeLiveLines(ch.urls);
            return urls.length ? [{ name: ch.name.trim(), urls }] : [];
          })
        : [];
      if (channels.length === 0) continue;
      groups.push({
        name: g.name.trim(),
        ...(typeof g.password === "string" && g.password.trim()
          ? { password: g.password.trim() }
          : {}),
        channels,
      });
    }
    if (groups.length === 0) return c.json({ error: "没有可导入的频道" }, 400);
    // 新建的频道组与频道记为从该外部直播源导入
    const stats = await importParsedGroups(
      db,
      groups,
      importedSource({
        type: "external-live-source",
        id: record.id,
        name: record.name,
      }),
    );
    return c.json({ ...stats, importedFrom: record.url });
  });

  app.route("/api/external-live-sources", router);
}
