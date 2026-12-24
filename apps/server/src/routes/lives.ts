import { Hono } from "hono";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  normalizeLiveLines,
  parseLiveLine,
  parseLiveTxt,
  serializeLiveM3u,
  serializeLiveTxt,
  formatImportSkipDetail,
  type ImportSkippedDuplicate,
  type ListingStatus,
  type LiveChannel,
  type LiveGroup,
  type LiveLineCheckResult,
  type ParsedLiveGroup,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { liveChannelGroups, liveChannels, liveGroups } from "../db/schema.js";
import { TVBOX_UA } from "../user-agent.js";
import { handleListingStatusBatch, parseListingStatus } from "../listing-status.js";
import {
  importedSource,
  resolveSourceForCreate,
  resolveSourceInput,
  sourceSet,
  sourceToDto,
  type SourceColumns,
  type SourceRow,
} from "../source.js";

/** 行 → 列表用的「来源 / 上架状态 / 添加时间 / 更新时间」字段 */
function identityFields(
  row: SourceRow & {
    listingStatus: string;
    createdAt: Date;
    updatedAt: Date;
  },
) {
  return {
    source: sourceToDto(row),
    listingStatus: row.listingStatus as ListingStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 刷新频道与频道组的更新时间：归属关系变化（频道加入 / 移出组、组内排序）时调用，
 * 让「更新时间」反映条目内容的最后一次变化。
 */
async function touchMembers(
  db: AppDatabase["db"],
  groupIds: number[],
  channelIds: number[],
  now: Date,
): Promise<void> {
  if (groupIds.length) {
    await db.update(liveGroups).set({ updatedAt: now }).where(inArray(liveGroups.id, groupIds));
  }
  if (channelIds.length) {
    await db
      .update(liveChannels)
      .set({ updatedAt: now })
      .where(inArray(liveChannels.id, channelIds));
  }
}

function channelToDto(row: typeof liveChannels.$inferSelect): LiveChannel {
  return {
    id: row.id,
    name: row.name,
    urls: normalizeLiveLines(JSON.parse(row.urls)),
    ...identityFields(row),
  };
}

/** 频道归属组 id 列表（按组 id 升序，稳定输出） */
async function channelGroupIds(db: AppDatabase["db"], channelId: number): Promise<number[]> {
  const rows = await db
    .select({ groupId: liveChannelGroups.groupId })
    .from(liveChannelGroups)
    .where(eq(liveChannelGroups.channelId, channelId))
    .orderBy(asc(liveChannelGroups.groupId));
  return rows.map((r) => r.groupId);
}

/** 新加入组的频道追加到组内末尾 */
async function nextChannelSortOrder(db: AppDatabase["db"], groupId: number): Promise<number> {
  const [last] = await db
    .select({ sortOrder: liveChannelGroups.sortOrder })
    .from(liveChannelGroups)
    .where(eq(liveChannelGroups.groupId, groupId))
    .orderBy(desc(liveChannelGroups.sortOrder), desc(liveChannelGroups.channelId))
    .limit(1);
  return last ? last.sortOrder + 1 : 0;
}

async function loadGroups(
  db: AppDatabase["db"],
  listingStatus?: ListingStatus,
): Promise<LiveGroup[]> {
  const groups = await db
    .select()
    .from(liveGroups)
    .where(listingStatus ? eq(liveGroups.listingStatus, listingStatus) : undefined)
    .orderBy(asc(liveGroups.id));
  if (groups.length === 0) return [];
  const channels = await db.select().from(liveChannels).orderBy(asc(liveChannels.id));
  const links = await db
    .select()
    .from(liveChannelGroups)
    .orderBy(
      asc(liveChannelGroups.groupId),
      asc(liveChannelGroups.sortOrder),
      asc(liveChannelGroups.channelId),
    );
  const channelById = new Map(channels.map((c) => [c.id, c] as const));
  const channelsByGroup = new Map<number, LiveChannel[]>();
  for (const link of links) {
    const row = channelById.get(link.channelId);
    if (!row) continue;
    const arr = channelsByGroup.get(link.groupId) ?? [];
    arr.push(channelToDto(row));
    channelsByGroup.set(link.groupId, arr);
  }
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    ...(g.password ? { password: g.password } : {}),
    channels: channelsByGroup.get(g.id) ?? [],
    ...identityFields(g),
  }));
}

/** 按给定频道组 id 顺序构建 TXT（直播订阅地址用，顺序即订阅内组顺序） */
export async function buildTxtFromGroups(
  db: AppDatabase["db"],
  groupIds: number[],
): Promise<string> {
  if (groupIds.length === 0) return "";
  const all = await loadGroups(db);
  const byId = new Map(all.map((g) => [g.id, g] as const));
  const enabled = groupIds.flatMap((id) => {
    const g = byId.get(id);
    if (!g) return [];
    const channels = g.channels.map((ch) => ({ name: ch.name, urls: ch.urls }));
    if (channels.length === 0) return [];
    return [
      {
        name: g.name,
        ...(g.password ? { password: g.password } : {}),
        channels,
      },
    ];
  });
  return serializeLiveTxt(enabled);
}

/**
 * 按频道名把解析出的频道并入库：频道名全局唯一，同名频道合并线路并可归属多个组。
 * 线路地址（精确字符串）命中库内已有线路时跳过该线路，不重复建条目、不覆盖已有频道；
 * 其余同名组归并、同名频道合并新线路、来源只写新建条目等既有行为保持不变。
 * 返回新建/合并统计与按线路地址跳过的明细。
 */
export async function importParsedGroups(
  db: AppDatabase["db"],
  groups: ParsedLiveGroup[],
  source: SourceColumns,
): Promise<{
  groupsCreated: number;
  channelsCreated: number;
  urlsMerged: number;
  duplicateSkipped: ImportSkippedDuplicate[];
  skipped: string[];
}> {
  const existingGroups = await loadGroups(db);
  const allChannelRows = await db.select().from(liveChannels);
  const channelByName = new Map(allChannelRows.map((c) => [c.name, channelToDto(c)] as const));
  const lineOwnerByUrl = new Map<string, { channelId: number; channelName: string }>();
  for (const row of allChannelRows) {
    for (const line of normalizeLiveLines(JSON.parse(row.urls))) {
      if (!lineOwnerByUrl.has(line.url)) {
        lineOwnerByUrl.set(line.url, { channelId: row.id, channelName: row.name });
      }
    }
  }
  const duplicateSkipped: ImportSkippedDuplicate[] = [];
  const skipped: string[] = [];
  const seenBatchUrls = new Set<string>();
  let groupsCreated = 0;
  let channelsCreated = 0;
  let urlsMerged = 0;
  const now = new Date();

  for (const g of groups) {
    const channels = g.channels.flatMap((ch) => {
      const newLines: LiveChannel["urls"] = [];
      for (const line of ch.urls) {
        const owner = lineOwnerByUrl.get(line.url);
        if (owner) {
          const detail: ImportSkippedDuplicate = {
            field: "线路地址",
            value: line.url,
            existingKind: "频道",
            existingName: owner.channelName,
            existingId: owner.channelId,
            name: ch.name,
          };
          duplicateSkipped.push(detail);
          skipped.push(formatImportSkipDetail(detail));
          continue;
        }
        if (seenBatchUrls.has(line.url)) {
          skipped.push(`${ch.name}：线路地址批内重复（${line.url}）`);
          continue;
        }
        seenBatchUrls.add(line.url);
        newLines.push(line);
      }
      // 已有同名频道即便无新线路也保留归属归并；全新频道若无可用线路则不创建
      if (newLines.length === 0 && !channelByName.has(ch.name)) return [];
      return [{ name: ch.name, urls: newLines }];
    });
    if (channels.length === 0) continue;

    let groupRow = existingGroups.find((eg) => eg.name === g.name && eg.password === g.password);
    let groupIsNew = false;
    if (!groupRow) {
      const [row] = await db
        .insert(liveGroups)
        .values({ name: g.name, password: g.password ?? null, ...sourceSet(source) })
        .returning();
      const created: LiveGroup = {
        id: row!.id,
        name: row!.name,
        ...(row!.password ? { password: row!.password } : {}),
        channels: [],
        ...identityFields(row!),
      };
      existingGroups.push(created);
      groupRow = created;
      groupIsNew = true;
      groupsCreated++;
    }
    for (const ch of channels) {
      let canonical = channelByName.get(ch.name);
      const channelIsNew = !canonical;
      if (canonical) {
        const merged = [...canonical.urls];
        for (const u of ch.urls) {
          if (!merged.some((e) => e.url === u.url)) {
            merged.push(u);
            urlsMerged++;
          }
        }
        if (merged.length > canonical.urls.length) {
          await db
            .update(liveChannels)
            .set({ urls: JSON.stringify(merged), updatedAt: now })
            .where(eq(liveChannels.id, canonical.id));
          canonical.urls = merged;
        }
        for (const u of ch.urls) {
          lineOwnerByUrl.set(u.url, { channelId: canonical.id, channelName: canonical.name });
        }
      } else {
        const [row] = await db
          .insert(liveChannels)
          .values({ name: ch.name, urls: JSON.stringify(ch.urls), ...sourceSet(source) })
          .returning();
        canonical = channelToDto(row!);
        channelByName.set(ch.name, canonical);
        for (const u of ch.urls) {
          lineOwnerByUrl.set(u.url, { channelId: canonical.id, channelName: canonical.name });
        }
        channelsCreated++;
      }
      // 关联到当前组（已存在则忽略，新关联追加到组内末尾）
      const linked = await db
        .insert(liveChannelGroups)
        .values({
          channelId: canonical.id,
          groupId: groupRow.id,
          sortOrder: await nextChannelSortOrder(db, groupRow.id),
        })
        .onConflictDoNothing();
      // 新建的组与频道时间戳已是最新的；只刷新「因新增成员而被改动」的已有条目
      if (linked.changes > 0) {
        await touchMembers(
          db,
          groupIsNew ? [] : [groupRow.id],
          channelIsNew ? [] : [canonical.id],
          now,
        );
      }
    }
  }

  return { groupsCreated, channelsCreated, urlsMerged, duplicateSkipped, skipped };
}

const LINE_CHECK_TIMEOUT_MS = 8000;
const LINE_CHECK_MAX = 100;
const BATCH_MAX = 100;

/** 单条播放线路探测；纯探测、不落库 */
async function probeLine(
  url: string,
  fetchFn: typeof fetch,
): Promise<Omit<LiveLineCheckResult, "name">> {
  const started = Date.now();
  try {
    const res = await fetchFn(url, {
      method: "GET",
      signal: AbortSignal.timeout(LINE_CHECK_TIMEOUT_MS),
      headers: { "User-Agent": TVBOX_UA },
      redirect: "follow",
    });
    // 2xx / 3xx 视为连通；3xx 已由 redirect:follow 跟到最终地址
    const ok = res.ok || (res.status >= 300 && res.status < 400);
    return {
      url,
      ok,
      latencyMs: Date.now() - started,
      reason: ok ? null : `HTTP ${res.status}`,
    };
  } catch (err) {
    const name = (err as { name?: string }).name;
    const reason =
      name === "TimeoutError" || name === "AbortError"
        ? `超时(${LINE_CHECK_TIMEOUT_MS / 1000}s)`
        : String((err as Error).message ?? err).slice(0, 100);
    return { url, ok: false, latencyMs: Date.now() - started, reason };
  }
}

/** 探测入参：兼容字符串（含 `$线路名`）与结构化线路；非法项保留以便回报原因 */
function toCheckInput(raw: unknown): { url: string; name?: string } | null {
  if (typeof raw === "string") {
    return parseLiveLine(raw) ?? { url: raw.trim() };
  }
  if (raw && typeof raw === "object") {
    const r = raw as { url?: unknown; name?: unknown };
    if (typeof r.url !== "string") return null;
    const line: { url: string; name?: string } = { url: r.url.trim() };
    if (typeof r.name === "string" && r.name.trim()) line.name = r.name.trim();
    return line;
  }
  return null;
}

/** 校验正整数 id 且不重复 */
const isIdArray = (a: unknown): a is number[] =>
  Array.isArray(a) &&
  a.every((n) => Number.isInteger(n) && (n as number) > 0) &&
  new Set(a).size === a.length;

/**
 * 直播源管理路由（/api/lives/*，受登录保护）：
 * 分组 CRUD、频道 CRUD（多组归属）、txt 导入导出。
 */
export function registerLiveRoutes(
  app: Hono,
  { db }: AppDatabase,
  { fetchFn = fetch }: { fetchFn?: typeof fetch } = {},
) {
  const router = new Hono();

  // 播放线路连通性探测（纯探测、不落库）：须注册在 /:id/* 动态路由之前
  router.post("/check-lines", async (c) => {
    const body = await c.req.json<{ urls?: unknown }>().catch(() => null);
    if (!body || !Array.isArray(body.urls)) {
      return c.json({ error: "请提供 urls 数组" }, 400);
    }
    if (body.urls.length === 0) return c.json({ results: [] });
    if (body.urls.length > LINE_CHECK_MAX) {
      return c.json({ error: `单次最多 ${LINE_CHECK_MAX} 条` }, 400);
    }
    // 结果顺序与入参一致，便于前端对位回填
    const results: LiveLineCheckResult[] = await Promise.all(
      body.urls.map(async (raw) => {
        const line = toCheckInput(raw);
        if (!line || !/^https?:\/\//i.test(line.url)) {
          return {
            url: typeof raw === "string" ? raw : String(line?.url ?? ""),
            ok: false,
            latencyMs: 0,
            reason: "非法地址",
          };
        }
        const result = await probeLine(line.url, fetchFn);
        return { ...result, ...(line.name ? { name: line.name } : {}) };
      }),
    );
    return c.json({ results });
  });

  /** 批量 ids 解析：非法返回 null，重复去重 */
  function parseBatchIds(body: unknown): number[] | null {
    const raw = (body as { ids?: unknown } | null)?.ids;
    if (!Array.isArray(raw) || raw.length > BATCH_MAX) return null;
    const ids = raw.map(Number);
    if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
    return [...new Set(ids)];
  }

  router.get("/", async (c) => {
    const param = c.req.query("listingStatus");
    const listingStatus = param ? (parseListingStatus(param) ?? undefined) : undefined;
    if (param && !listingStatus) return c.json({ error: "listingStatus 筛选值非法" }, 400);
    return c.json({ items: await loadGroups(db, listingStatus) });
  });

  // 批量上架 / 下架分组（注册在 /:id/* 动态路由之前）
  router.post("/batch/listing-status", async (c) => handleListingStatusBatch(c, db, "liveGroups"));

  // 批量删除分组：只删归属关联，频道保留（注册在 /:id/* 动态路由之前）
  router.post("/batch/delete", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    if (!ids.length) return c.json({ deleted: 0, missing: 0 });
    const rows = await db
      .delete(liveGroups)
      .where(inArray(liveGroups.id, ids))
      .returning({ id: liveGroups.id });
    return c.json({ deleted: rows.length, missing: ids.length - rows.length });
  });

  // 批量上架 / 下架频道（注册在 /:id/* 动态路由之前）
  router.post("/channels/batch/listing-status", async (c) =>
    handleListingStatusBatch(c, db, "liveChannels"),
  );

  // 批量删除频道：硬删，关联与方案成员随之级联移除
  router.post("/channels/batch/delete", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    if (!ids.length) return c.json({ deleted: 0, missing: 0 });
    const rows = await db
      .delete(liveChannels)
      .where(inArray(liveChannels.id, ids))
      .returning({ id: liveChannels.id });
    return c.json({ deleted: rows.length, missing: ids.length - rows.length });
  });

  // 全库频道（含未归属任何组的频道），供频道组详情页「频道库」检索
  router.get("/channels", async (c) => {
    const param = c.req.query("listingStatus");
    const listingStatus = param ? (parseListingStatus(param) ?? undefined) : undefined;
    if (param && !listingStatus) return c.json({ error: "listingStatus 筛选值非法" }, 400);
    const channels = await db
      .select()
      .from(liveChannels)
      .where(listingStatus ? eq(liveChannels.listingStatus, listingStatus) : undefined)
      .orderBy(asc(liveChannels.id));
    const links = await db.select().from(liveChannelGroups);
    const groupsByChannel = new Map<number, number[]>();
    for (const link of links) {
      const arr = groupsByChannel.get(link.channelId) ?? [];
      arr.push(link.groupId);
      groupsByChannel.set(link.channelId, arr);
    }
    return c.json({
      items: channels.map((ch) => ({
        ...channelToDto(ch),
        groupIds: (groupsByChannel.get(ch.id) ?? []).sort((a, b) => a - b),
      })),
    });
  });

  /**
   * 新建频道的公共部分：校验名称与线路、查重、落库。
   * 来源默认记为手动添加（可由请求体改），新建默认下架（列默认值）。
   */
  async function createChannel(body: { name?: string; urls?: unknown; source?: unknown } | null) {
    const name = body?.name?.trim();
    const urls = normalizeLiveLines(body?.urls);
    if (!name) return { status: 400, body: { error: "频道名称不能为空" } } as const;
    if (name.length > 50)
      return { status: 400, body: { error: "频道名称不能超过 50 字" } } as const;
    if (urls.length === 0) {
      return { status: 400, body: { error: "至少需要一个 http(s) 播放地址" } } as const;
    }
    const source = await resolveSourceForCreate(db, body?.source);
    if (!source.ok) return { status: 400, body: { error: source.error } } as const;
    const [dupe] = await db.select().from(liveChannels).where(eq(liveChannels.name, name));
    if (dupe) return { status: 409, body: { error: `频道名称「${name}」已存在` } } as const;
    const [row] = await db
      .insert(liveChannels)
      .values({ name, urls: JSON.stringify(urls), ...sourceSet(source.value) })
      .returning();
    return { status: 201, body: channelToDto(row!) } as const;
  }

  // 新建频道（不归属任何组，进入频道库）；频道名全局唯一
  router.post("/channels", async (c) => {
    const created = await createChannel(
      await c.req.json<{ name?: string; urls?: unknown; source?: unknown }>().catch(() => null),
    );
    return c.json(created.body, created.status);
  });

  // 新建分组
  router.post("/", async (c) => {
    const body = await c.req
      .json<{ name?: string; password?: string; source?: unknown }>()
      .catch(() => null);
    const name = body?.name?.trim();
    if (!name) return c.json({ error: "分组名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "分组名称不能超过 50 字" }, 400);
    const password = body?.password?.trim() || null;
    const source = await resolveSourceForCreate(db, body?.source);
    if (!source.ok) return c.json({ error: source.error }, 400);
    const dupe = await db.select().from(liveGroups).where(eq(liveGroups.name, name));
    if (dupe.length) return c.json({ error: "同名分组已存在" }, 409);
    const [row] = await db
      .insert(liveGroups)
      .values({ name, password, ...sourceSet(source.value) })
      .returning();
    return c.json(
      {
        id: row!.id,
        name: row!.name,
        ...(row!.password ? { password: row!.password } : {}),
        channels: [],
        ...identityFields(row!),
      },
      201,
    );
  });

  // 更新分组（改名 / 改密码 / 改来源 / 改上架状态）
  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const body = await c.req
      .json<{ name?: string; password?: string; source?: unknown; listingStatus?: unknown }>()
      .catch(() => null);
    const patch: Partial<typeof liveGroups.$inferInsert> & { updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (body?.name !== undefined) {
      const name = body.name.trim();
      if (!name) return c.json({ error: "分组名称不能为空" }, 400);
      if (name.length > 50) return c.json({ error: "分组名称不能超过 50 字" }, 400);
      patch.name = name;
    }
    if (body?.password !== undefined) patch.password = body.password.trim() || null;
    // 来源可改：未传 source 时保持不变
    if (body?.source !== undefined) {
      const source = await resolveSourceInput(db, body.source);
      if (!source.ok) return c.json({ error: source.error }, 400);
      Object.assign(patch, sourceSet(source.value));
    }
    if (body?.listingStatus !== undefined) {
      const listingStatus = parseListingStatus(body.listingStatus);
      if (!listingStatus) return c.json({ error: "listingStatus 必须是 listed 或 unlisted" }, 400);
      patch.listingStatus = listingStatus;
    }
    const keys = Object.keys(patch).filter((key) => key !== "updatedAt");
    if (keys.length === 0) return c.json({ error: "没有需要更新的字段" }, 400);
    const [row] = await db.update(liveGroups).set(patch).where(eq(liveGroups.id, id)).returning();
    if (!row) return c.json({ error: "分组不存在" }, 404);
    return c.json({
      id: row.id,
      name: row.name,
      ...(row.password ? { password: row.password } : {}),
      ...identityFields(row),
    });
  });

  // 删除分组：只删关联，不删频道
  router.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const [row] = await db.delete(liveGroups).where(eq(liveGroups.id, id)).returning();
    if (!row) return c.json({ error: "分组不存在" }, 404);
    return c.json({ ok: true });
  });

  // 新建频道（同时归属路径指定的分组）；频道名全局唯一
  router.post("/:id/channels", async (c) => {
    const groupId = Number(c.req.param("id"));
    if (!Number.isInteger(groupId) || groupId <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const [group] = await db.select().from(liveGroups).where(eq(liveGroups.id, groupId));
    if (!group) return c.json({ error: "分组不存在" }, 404);

    const body = await c.req
      .json<{ name?: string; urls?: unknown; source?: unknown }>()
      .catch(() => null);
    const created = await createChannel(body);
    if (created.status !== 201) return c.json(created.body, created.status);
    await db
      .insert(liveChannelGroups)
      .values({
        channelId: created.body.id,
        groupId,
        sortOrder: await nextChannelSortOrder(db, groupId),
      })
      .onConflictDoNothing();
    // 频道组多了一个成员，算作频道组被改动
    await touchMembers(db, [groupId], [], new Date());
    return c.json(created.body, 201);
  });

  // 调整频道在组内的展示顺序：channelIds 必须恰好是该组当前全部频道
  router.put("/:id/channels/order", async (c) => {
    const groupId = Number(c.req.param("id"));
    if (!Number.isInteger(groupId) || groupId <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const body = await c.req.json<{ channelIds?: unknown }>().catch(() => null);
    const channelIds = body?.channelIds;
    if (!isIdArray(channelIds)) {
      return c.json({ error: "channelIds 必须是不重复的正整数数组" }, 400);
    }
    const [group] = await db.select().from(liveGroups).where(eq(liveGroups.id, groupId));
    if (!group) return c.json({ error: "分组不存在" }, 404);
    const current = await db
      .select({ channelId: liveChannelGroups.channelId })
      .from(liveChannelGroups)
      .where(eq(liveChannelGroups.groupId, groupId));
    const currentIds = new Set(current.map((r) => r.channelId));
    if (
      channelIds.length !== currentIds.size ||
      channelIds.some((channelId) => !currentIds.has(channelId))
    ) {
      return c.json({ error: "channelIds 必须包含该分组的全部频道且不重复" }, 400);
    }
    for (const [index, channelId] of channelIds.entries()) {
      await db
        .update(liveChannelGroups)
        .set({ sortOrder: index })
        .where(
          and(eq(liveChannelGroups.groupId, groupId), eq(liveChannelGroups.channelId, channelId)),
        );
    }
    // 组内顺序变化即频道组内容变化
    await db.update(liveGroups).set({ updatedAt: new Date() }).where(eq(liveGroups.id, groupId));
    return c.json({ channelIds });
  });

  // 更新频道（改名/改地址/改来源/改上架状态），不再接受 groupId；归属用 /channels/:id/groups
  router.put("/channels/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的频道 id" }, 400);
    const body = await c.req
      .json<{ name?: string; urls?: unknown; source?: unknown; listingStatus?: unknown }>()
      .catch(() => null);
    const patch: Partial<typeof liveChannels.$inferInsert> & { updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (body?.listingStatus !== undefined) {
      const listingStatus = parseListingStatus(body.listingStatus);
      if (!listingStatus) return c.json({ error: "listingStatus 必须是 listed 或 unlisted" }, 400);
      patch.listingStatus = listingStatus;
    }
    // 来源可改：未传 source 时保持不变
    if (body?.source !== undefined) {
      const source = await resolveSourceInput(db, body.source);
      if (!source.ok) return c.json({ error: source.error }, 400);
      Object.assign(patch, sourceSet(source.value));
    }
    if (body?.name !== undefined) {
      const name = body.name.trim();
      if (!name) return c.json({ error: "频道名称不能为空" }, 400);
      if (name.length > 50) return c.json({ error: "频道名称不能超过 50 字" }, 400);
      const [dupe] = await db.select().from(liveChannels).where(eq(liveChannels.name, name));
      if (dupe && dupe.id !== id) return c.json({ error: `频道名称「${name}」已存在` }, 409);
      patch.name = name;
    }
    if (body?.urls !== undefined) {
      const urls = normalizeLiveLines(body.urls);
      if (urls.length === 0) return c.json({ error: "至少需要一个 http(s) 播放地址" }, 400);
      patch.urls = JSON.stringify(urls);
    }
    const [row] = await db
      .update(liveChannels)
      .set(patch)
      .where(eq(liveChannels.id, id))
      .returning();
    if (!row) return c.json({ error: "频道不存在" }, 404);
    return c.json(channelToDto(row));
  });

  // 读取频道归属的组 id（按组 id 升序）
  router.get("/channels/:id/groups", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的频道 id" }, 400);
    const [ch] = await db.select().from(liveChannels).where(eq(liveChannels.id, id));
    if (!ch) return c.json({ error: "频道不存在" }, 404);
    return c.json({ groupIds: await channelGroupIds(db, id) });
  });

  // 整体替换频道归属：groupIds 顺序无关（输出按组 id 升序）；允许空数组（零组频道）
  router.put("/channels/:id/groups", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的频道 id" }, 400);
    const [ch] = await db.select().from(liveChannels).where(eq(liveChannels.id, id));
    if (!ch) return c.json({ error: "频道不存在" }, 404);
    const body = await c.req.json<{ groupIds?: unknown }>().catch(() => null);
    const groupIds = body?.groupIds ?? [];
    if (!isIdArray(groupIds)) {
      return c.json({ error: "groupIds 必须是不重复的正整数数组" }, 400);
    }
    if (groupIds.length) {
      const rows = await db
        .select({ id: liveGroups.id })
        .from(liveGroups)
        .where(inArray(liveGroups.id, groupIds));
      const found = new Set(rows.map((r) => r.id));
      const missing = groupIds.filter((gid) => !found.has(gid));
      if (missing.length) return c.json({ error: `分组不存在：${missing.join("、")}` }, 400);
    }
    const existingLinks = await db
      .select({ groupId: liveChannelGroups.groupId, sortOrder: liveChannelGroups.sortOrder })
      .from(liveChannelGroups)
      .where(eq(liveChannelGroups.channelId, id));
    const existingOrder = new Map(existingLinks.map((l) => [l.groupId, l.sortOrder] as const));
    // 归属变化：频道与增减了成员的频道组都算被改动；归属没变则不刷新更新时间
    const before = new Set(existingLinks.map((l) => l.groupId));
    const membershipChanged =
      groupIds.length !== before.size || groupIds.some((groupId) => !before.has(groupId));
    const touchedGroups = [...new Set([...groupIds, ...before])];
    await db.delete(liveChannelGroups).where(eq(liveChannelGroups.channelId, id));
    if (groupIds.length) {
      const rows = [];
      for (const groupId of groupIds) {
        rows.push({
          channelId: id,
          groupId,
          sortOrder: existingOrder.get(groupId) ?? (await nextChannelSortOrder(db, groupId)),
        });
      }
      await db.insert(liveChannelGroups).values(rows);
    }
    if (membershipChanged) await touchMembers(db, touchedGroups, [id], new Date());
    return c.json({ groupIds: await channelGroupIds(db, id) });
  });

  // 删除频道（硬删；关联与方案成员随之级联移除）
  router.delete("/channels/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的频道 id" }, 400);
    const [row] = await db.delete(liveChannels).where(eq(liveChannels.id, id)).returning();
    if (!row) return c.json({ error: "频道不存在" }, 404);
    return c.json({ ok: true });
  });

  // txt 导入：按频道名全局去重、合并线路与归属
  router.post("/import-txt", async (c) => {
    const body = await c.req.json<{ text?: string }>().catch(() => null);
    const text = body?.text;
    if (!text?.trim()) return c.json({ error: "请粘贴直播源 txt 内容" }, 400);

    const { groups, warnings } = parseLiveTxt(text);
    if (groups.length === 0) {
      return c.json({ error: "未解析出任何分组（请确认是 txt 格式：分组名,#genre#）" }, 422);
    }

    // 粘贴导入没有对应的外部源：记为导入，来源标识留空
    const stats = await importParsedGroups(db, groups, importedSource(null));
    return c.json({ ...stats, warnings });
  });

  // 导出：按 format 选 txt/m3u；ids 省略时导出全部，否则只导出指定分组
  router.get("/export", async (c) => {
    const format = c.req.query("format") === "m3u" ? "m3u" : "txt";
    const idsParam = c.req.query("ids");
    const ids = idsParam
      ? idsParam
          .split(",")
          .map((id) => Number(id.trim()))
          .filter((id) => Number.isInteger(id) && id > 0)
      : null;
    let groups = await loadGroups(db);
    if (ids) {
      const wanted = new Set(ids);
      groups = groups.filter((g) => wanted.has(g.id));
    }
    const parsed = groups.map((g) => ({
      name: g.name,
      ...(g.password ? { password: g.password } : {}),
      channels: g.channels.map((ch) => ({ name: ch.name, urls: ch.urls })),
    }));
    const text = format === "m3u" ? serializeLiveM3u(parsed) : serializeLiveTxt(parsed);
    return c.text(text);
  });

  // txt 导出（全部内容——备份/分享用，与方案成员无关）
  router.get("/export-txt", async (c) => {
    const groups = await loadGroups(db);
    const txt = serializeLiveTxt(
      groups.map((g) => ({
        name: g.name,
        ...(g.password ? { password: g.password } : {}),
        channels: g.channels.map((ch) => ({ name: ch.name, urls: ch.urls })),
      })),
    );
    return c.text(txt);
  });

  app.route("/api/lives", router);
}

export { loadGroups };
