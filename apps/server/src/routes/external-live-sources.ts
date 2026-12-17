import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import {
  detectExternalLiveCategory,
  normalizeLiveLines,
  parseLiveFile,
  type ExternalLiveCategory,
  type ExternalLiveSource,
  type ParsedLiveEntry,
  type ParsedLiveGroup,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { externalLiveSources } from "../db/schema.js";
import { fetchConfigText } from "../config-fetch.js";
import { importParsedGroups } from "./lives.js";

const CHECK_TIMEOUT_MS = 8000;
const CHECK_UA = "Mozilla/5.0 (TVBox Hub connectivity check)";

/** 纯连通性探测：GET 订阅地址，2xx 即连通；不解析内容、不改写快照、不落库 */
async function probeConnectivity(
  url: string,
  fetchFn: typeof fetch,
): Promise<{ ok: boolean; latencyMs: number; reason: string | null }> {
  const started = Date.now();
  try {
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      headers: { "User-Agent": CHECK_UA },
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

/** 外部订阅条目落库：url 唯一，重复导入即更新属性而非新建 */
export async function upsertExternalLiveSource(
  db: AppDatabase["db"],
  entry: ParsedLiveEntry,
): Promise<{ id: number; created: boolean }> {
  const [existing] = await db
    .select()
    .from(externalLiveSources)
    .where(eq(externalLiveSources.url, entry.url));
  const values = {
    name: entry.name,
    type: entry.type ?? null,
    epg: entry.epg ?? null,
    playerType: entry.playerType ?? null,
    updatedAt: new Date(),
  };
  if (existing) {
    await db.update(externalLiveSources).set(values).where(eq(externalLiveSources.id, existing.id));
    return { id: existing.id, created: false };
  }
  const [row] = await db
    .insert(externalLiveSources)
    .values({ ...values, url: entry.url })
    .returning();
  return { id: row!.id, created: true };
}

/**
 * 外部直播源路由（/api/external-live-sources/*，受登录保护）：
 * CRUD + 显式「重新拉取」+ 只读快照解析 + 勾选导入频道。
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

  router.post("/", async (c) => {
    const body = await c.req
      .json<{ name?: string; url?: string; type?: string; epg?: string; playerType?: number }>()
      .catch(() => null);
    const name = body?.name?.trim();
    const url = body?.url?.trim();
    if (!name) return c.json({ error: "名称不能为空" }, 400);
    if (!url || !/^https?:\/\//i.test(url)) return c.json({ error: "请填写 http(s) 订阅地址" }, 400);
    const [dupe] = await db.select().from(externalLiveSources).where(eq(externalLiveSources.url, url));
    if (dupe) return c.json({ error: "该订阅地址已存在" }, 409);
    const [row] = await db
      .insert(externalLiveSources)
      .values({
        name,
        url,
        type: body?.type?.trim() || null,
        epg: body?.epg?.trim() || null,
        playerType: body?.playerType ?? null,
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
    const [current] = await db.select().from(externalLiveSources).where(eq(externalLiveSources.id, id));
    if (!current) return c.json({ error: "外部直播源不存在" }, 404);
    const body = await c.req
      .json<{ name?: string; type?: string | null; epg?: string | null; playerType?: number | null }>()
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
    const [row] = await db.delete(externalLiveSources).where(eq(externalLiveSources.id, id)).returning();
    if (!row) return c.json({ error: "外部直播源不存在" }, 404);
    return c.json({ ok: true });
  });

  // 读取最近快照原文（只读、不联网）；详情页面据此展示首次添加或重新拉取存下的内容
  router.get("/:id/raw", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db.select().from(externalLiveSources).where(eq(externalLiveSources.id, id));
    if (!record) return c.json({ error: "外部直播源不存在" }, 404);
    return c.json({ text: record.lastContent });
  });

  // 显式重新拉取：覆盖最近快照；失败保留旧内容
  router.post("/:id/raw", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db.select().from(externalLiveSources).where(eq(externalLiveSources.id, id));
    if (!record) return c.json({ error: "外部直播源不存在" }, 404);
    try {
      return c.json(await refreshSnapshot(db, id, record.url, fetchFn));
    } catch (err) {
      return c.json({ error: `抓取失败：${String((err as Error).message ?? err)}` }, 502);
    }
  });

  // 连通性探测：纯 GET 订阅地址判 2xx，不落库、不改写快照；抓取仍只由 POST /:id/raw 触发
  router.post("/:id/check", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db.select().from(externalLiveSources).where(eq(externalLiveSources.id, id));
    if (!record) return c.json({ error: "外部直播源不存在" }, 404);
    return c.json(await probeConnectivity(record.url, fetchFn));
  });

  // 只读快照解析（TXT / M3U 自动识别），不联网
  router.get("/:id/parsed", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的 id" }, 400);
    const [record] = await db.select().from(externalLiveSources).where(eq(externalLiveSources.id, id));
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
    const [record] = await db.select().from(externalLiveSources).where(eq(externalLiveSources.id, id));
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
    const stats = await importParsedGroups(db, groups);
    return c.json({ ...stats, importedFrom: record.url });
  });

  app.route("/api/external-live-sources", router);
}
