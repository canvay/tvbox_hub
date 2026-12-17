import { Hono } from "hono";
import { asc, eq, inArray } from "drizzle-orm";
import {
  normalizeLiveLines,
  parseLiveTxt,
  serializeLiveLine,
  serializeLiveTxt,
  type LiveChannel,
  type LiveGroup,
  type ParsedLiveGroup,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { liveChannelGroups, liveChannels, liveGroups } from "../db/schema.js";

function channelToDto(row: { id: number; name: string; urls: string }): LiveChannel {
  return { id: row.id, name: row.name, urls: normalizeLiveLines(JSON.parse(row.urls)) };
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

async function loadGroups(db: AppDatabase["db"]): Promise<LiveGroup[]> {
  const groups = await db.select().from(liveGroups).orderBy(asc(liveGroups.id));
  if (groups.length === 0) return [];
  const channels = await db.select().from(liveChannels).orderBy(asc(liveChannels.id));
  const links = await db.select().from(liveChannelGroups);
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
 * 返回新建/合并统计。
 */
export async function importParsedGroups(
  db: AppDatabase["db"],
  groups: ParsedLiveGroup[],
): Promise<{ groupsCreated: number; channelsCreated: number; urlsMerged: number }> {
  const existingGroups = await loadGroups(db);
  const allChannelRows = await db.select().from(liveChannels);
  const channelByName = new Map(allChannelRows.map((c) => [c.name, channelToDto(c)] as const));
  let groupsCreated = 0;
  let channelsCreated = 0;
  let urlsMerged = 0;

  for (const g of groups) {
    let groupRow = existingGroups.find((eg) => eg.name === g.name && eg.password === g.password);
    if (!groupRow) {
      const [row] = await db
        .insert(liveGroups)
        .values({ name: g.name, password: g.password ?? null })
        .returning();
      groupRow = {
        id: row!.id,
        name: row!.name,
        ...(row!.password ? { password: row!.password } : {}),
        channels: [],
      };
      existingGroups.push(groupRow);
      groupsCreated++;
    }
    for (const ch of g.channels) {
      let canonical = channelByName.get(ch.name);
      if (canonical) {
        const merged = [...canonical.urls];
        for (const u of ch.urls) {
          if (!merged.some((e) => serializeLiveLine(e) === serializeLiveLine(u))) {
            merged.push(u);
            urlsMerged++;
          }
        }
        if (merged.length > canonical.urls.length) {
          await db
            .update(liveChannels)
            .set({ urls: JSON.stringify(merged), updatedAt: new Date() })
            .where(eq(liveChannels.id, canonical.id));
          canonical.urls = merged;
        }
      } else {
        const [row] = await db
          .insert(liveChannels)
          .values({ name: ch.name, urls: JSON.stringify(ch.urls) })
          .returning();
        canonical = channelToDto(row!);
        channelByName.set(ch.name, canonical);
        channelsCreated++;
      }
      // 关联到当前组（已存在则忽略）
      await db
        .insert(liveChannelGroups)
        .values({ channelId: canonical.id, groupId: groupRow.id })
        .onConflictDoNothing();
    }
  }

  return { groupsCreated, channelsCreated, urlsMerged };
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
export function registerLiveRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  router.get("/", async (c) => {
    return c.json({ items: await loadGroups(db) });
  });

  // 全库频道（含未归属任何组的频道），供频道组详情页「频道库」检索
  router.get("/channels", async (c) => {
    const channels = await db.select().from(liveChannels).orderBy(asc(liveChannels.id));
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

  // 新建频道（不归属任何组，进入频道库）；频道名全局唯一
  router.post("/channels", async (c) => {
    const body = await c.req.json<{ name?: string; urls?: unknown }>().catch(() => null);
    const name = body?.name?.trim();
    const urls = normalizeLiveLines(body?.urls);
    if (!name) return c.json({ error: "频道名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "频道名称不能超过 50 字" }, 400);
    if (urls.length === 0) return c.json({ error: "至少需要一个 http(s) 播放地址" }, 400);
    const [dupe] = await db.select().from(liveChannels).where(eq(liveChannels.name, name));
    if (dupe) return c.json({ error: `频道名称「${name}」已存在` }, 409);
    const [row] = await db
      .insert(liveChannels)
      .values({ name, urls: JSON.stringify(urls) })
      .returning();
    return c.json(channelToDto(row!), 201);
  });

  // 新建分组
  router.post("/", async (c) => {
    const body = await c.req.json<{ name?: string; password?: string }>().catch(() => null);
    const name = body?.name?.trim();
    if (!name) return c.json({ error: "分组名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "分组名称不能超过 50 字" }, 400);
    const password = body?.password?.trim() || null;
    const dupe = await db.select().from(liveGroups).where(eq(liveGroups.name, name));
    if (dupe.length) return c.json({ error: "同名分组已存在" }, 409);
    const [row] = await db.insert(liveGroups).values({ name, password }).returning();
    return c.json(
      { id: row!.id, name: row!.name, ...(row!.password ? { password: row!.password } : {}), channels: [] },
      201,
    );
  });

  // 更新分组（改名 / 改密码）
  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const body = await c.req.json<{ name?: string; password?: string }>().catch(() => null);
    const name = body?.name?.trim();
    if (!name) return c.json({ error: "分组名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "分组名称不能超过 50 字" }, 400);
    const patch: { name: string; password?: string | null; updatedAt: Date } = {
      name,
      updatedAt: new Date(),
    };
    if (body?.password !== undefined) patch.password = body.password.trim() || null;
    const [row] = await db
      .update(liveGroups)
      .set(patch)
      .where(eq(liveGroups.id, id))
      .returning();
    if (!row) return c.json({ error: "分组不存在" }, 404);
    return c.json({ id: row.id, name: row.name, ...(row.password ? { password: row.password } : {}) });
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

    const body = await c.req.json<{ name?: string; urls?: unknown }>().catch(() => null);
    const name = body?.name?.trim();
    const urls = normalizeLiveLines(body?.urls);
    if (!name) return c.json({ error: "频道名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "频道名称不能超过 50 字" }, 400);
    if (urls.length === 0) return c.json({ error: "至少需要一个 http(s) 播放地址" }, 400);
    const [dupe] = await db.select().from(liveChannels).where(eq(liveChannels.name, name));
    if (dupe) return c.json({ error: `频道名称「${name}」已存在` }, 409);

    const [row] = await db
      .insert(liveChannels)
      .values({ name, urls: JSON.stringify(urls) })
      .returning();
    await db
      .insert(liveChannelGroups)
      .values({ channelId: row!.id, groupId })
      .onConflictDoNothing();
    return c.json(channelToDto(row!), 201);
  });

  // 更新频道（改名/改地址），不再接受 groupId；归属用 /channels/:id/groups
  router.put("/channels/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的频道 id" }, 400);
    const body = await c.req.json<{ name?: string; urls?: unknown }>().catch(() => null);
    const patch: { name?: string; urls?: string; updatedAt: Date } = { updatedAt: new Date() };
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
    const [row] = await db.update(liveChannels).set(patch).where(eq(liveChannels.id, id)).returning();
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
      const rows = await db.select({ id: liveGroups.id }).from(liveGroups).where(inArray(liveGroups.id, groupIds));
      const found = new Set(rows.map((r) => r.id));
      const missing = groupIds.filter((gid) => !found.has(gid));
      if (missing.length) return c.json({ error: `分组不存在：${missing.join("、")}` }, 400);
    }
    await db.delete(liveChannelGroups).where(eq(liveChannelGroups.channelId, id));
    if (groupIds.length) {
      await db
        .insert(liveChannelGroups)
        .values(groupIds.map((groupId) => ({ channelId: id, groupId })));
    }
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

    const stats = await importParsedGroups(db, groups);
    return c.json({ ...stats, warnings });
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
