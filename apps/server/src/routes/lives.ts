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
import { liveChannels, liveGroups } from "../db/schema.js";

function channelToDto(row: { id: number; name: string; urls: string }): LiveChannel {
  return { id: row.id, name: row.name, urls: normalizeLiveLines(JSON.parse(row.urls)) };
}

async function loadGroups(db: AppDatabase["db"]): Promise<LiveGroup[]> {
  const groups = await db.select().from(liveGroups).orderBy(asc(liveGroups.id));
  if (groups.length === 0) return [];
  const channels = await db
    .select()
    .from(liveChannels)
    .where(
      inArray(
        liveChannels.groupId,
        groups.map((g) => g.id),
      ),
    )
    .orderBy(asc(liveChannels.id));
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    ...(g.password ? { password: g.password } : {}),
    channels: channels.filter((ch) => ch.groupId === g.id).map(channelToDto),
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

/** 把解析出的频道组导入库：同名组（含密码）归并、同名频道合并线路 */
export async function importParsedGroups(
  db: AppDatabase["db"],
  groups: ParsedLiveGroup[],
): Promise<{ groupsCreated: number; channelsCreated: number; urlsMerged: number }> {
  const existingGroups = await loadGroups(db);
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
    const existingChannels = groupRow.channels;
    for (const ch of g.channels) {
      const existingCh = existingChannels.find((ec) => ec.name === ch.name);
      if (existingCh) {
        const merged = [...existingCh.urls];
        for (const u of ch.urls) {
          if (!merged.some((e) => serializeLiveLine(e) === serializeLiveLine(u))) {
            merged.push(u);
            urlsMerged++;
          }
        }
        if (merged.length > existingCh.urls.length) {
          await db
            .update(liveChannels)
            .set({ urls: JSON.stringify(merged), updatedAt: new Date() })
            .where(eq(liveChannels.id, existingCh.id));
          existingCh.urls = merged;
        }
      } else {
        const [row] = await db
          .insert(liveChannels)
          .values({ groupId: groupRow.id, name: ch.name, urls: JSON.stringify(ch.urls) })
          .returning();
        existingChannels.push(channelToDto(row!));
        channelsCreated++;
      }
    }
  }

  return { groupsCreated, channelsCreated, urlsMerged };
}

/**
 * 直播源管理路由（/api/lives/*，受登录保护）：
 * 分组/频道 CRUD、txt 导入导出。输出侧由默认方案成员频道驱动
 * （/api/config/live.txt，见 app.ts）。
 */
export function registerLiveRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  // 列表：分组含嵌套频道
  router.get("/", async (c) => {
    return c.json({ items: await loadGroups(db) });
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

  // 删除分组（级联删除频道）
  router.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const [row] = await db.delete(liveGroups).where(eq(liveGroups.id, id)).returning();
    if (!row) return c.json({ error: "分组不存在" }, 404);
    return c.json({ ok: true });
  });

  // 新建频道
  router.post("/:id/channels", async (c) => {
    const groupId = Number(c.req.param("id"));
    if (!Number.isInteger(groupId) || groupId <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const [group] = await db.select().from(liveGroups).where(eq(liveGroups.id, groupId));
    if (!group) return c.json({ error: "分组不存在" }, 404);

    const body = await c.req.json<{ name?: string; urls?: unknown }>().catch(() => null);
    const name = body?.name?.trim();
    const urls = normalizeLiveLines(body?.urls);
    if (!name) return c.json({ error: "频道名称不能为空" }, 400);
    if (urls.length === 0) return c.json({ error: "至少需要一个 http(s) 播放地址" }, 400);
    if (name.length > 50) return c.json({ error: "频道名称不能超过 50 字" }, 400);

    const [row] = await db
      .insert(liveChannels)
      .values({ groupId, name, urls: JSON.stringify(urls) })
      .returning();
    return c.json(channelToDto(row!), 201);
  });

  // 更新频道（改名/改地址）
  router.put("/channels/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的频道 id" }, 400);
    const body = await c.req.json<{ name?: string; urls?: unknown }>().catch(() => null);
    const patch: { name?: string; urls?: string; updatedAt: Date } = { updatedAt: new Date() };
    if (body?.name !== undefined) {
      const name = body.name.trim();
      if (!name) return c.json({ error: "频道名称不能为空" }, 400);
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

  // 删除频道
  router.delete("/channels/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的频道 id" }, 400);
    const [row] = await db.delete(liveChannels).where(eq(liveChannels.id, id)).returning();
    if (!row) return c.json({ error: "频道不存在" }, 404);
    return c.json({ ok: true });
  });

  // txt 导入：解析 → 同名分组归并、同频道地址合并 → 返回统计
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
