import { Hono } from "hono";
import { asc, eq, inArray } from "drizzle-orm";
import {
  parseLiveTxt,
  serializeLiveTxt,
  type LiveChannel,
  type LiveGroup,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { liveChannels, liveGroups } from "../db/schema.js";

function channelToDto(row: { id: number; name: string; urls: string; enabled: boolean }): LiveChannel {
  return { id: row.id, name: row.name, urls: JSON.parse(row.urls) as string[], enabled: row.enabled };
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
    enabled: g.enabled,
    channels: channels.filter((ch) => ch.groupId === g.id).map(channelToDto),
  }));
}

/** 输出用的序列化：仅启用的分组与频道 */
async function buildEnabledTxt(db: AppDatabase["db"]): Promise<string> {
  const groups = await loadGroups(db);
  const enabled = groups
    .filter((g) => g.enabled)
    .map((g) => ({
      name: g.name,
      channels: g.channels.filter((ch) => ch.enabled).map((ch) => ({ name: ch.name, urls: ch.urls })),
    }))
    .filter((g) => g.channels.length > 0);
  return serializeLiveTxt(enabled);
}

/**
 * 直播源管理路由（/api/lives/*，受登录保护）：
 * 分组/频道 CRUD、txt 导入导出。live.txt 的公开输出在 /api/config/live.txt。
 */
export function registerLiveRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  // 列表：分组含嵌套频道
  router.get("/", async (c) => {
    return c.json({ items: await loadGroups(db) });
  });

  // 新建分组
  router.post("/", async (c) => {
    const body = await c.req.json<{ name?: string }>().catch(() => null);
    const name = body?.name?.trim();
    if (!name) return c.json({ error: "分组名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "分组名称不能超过 50 字" }, 400);
    const dupe = await db.select().from(liveGroups).where(eq(liveGroups.name, name));
    if (dupe.length) return c.json({ error: "同名分组已存在" }, 409);
    const [row] = await db.insert(liveGroups).values({ name }).returning();
    return c.json({ id: row!.id, name: row!.name, enabled: row!.enabled, channels: [] }, 201);
  });

  // 更新分组（改名/启停）
  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的分组 id" }, 400);
    const body = await c.req.json<{ name?: string; enabled?: boolean }>().catch(() => null);
    const patch: { name?: string; enabled?: boolean; updatedAt: Date } = { updatedAt: new Date() };
    if (body?.name !== undefined) {
      const name = body.name.trim();
      if (!name) return c.json({ error: "分组名称不能为空" }, 400);
      patch.name = name;
    }
    if (body?.enabled !== undefined) {
      if (typeof body.enabled !== "boolean") return c.json({ error: "启用状态必须是布尔值" }, 400);
      patch.enabled = body.enabled;
    }
    const [row] = await db.update(liveGroups).set(patch).where(eq(liveGroups.id, id)).returning();
    if (!row) return c.json({ error: "分组不存在" }, 404);
    return c.json({ id: row.id, name: row.name, enabled: row.enabled });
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
    const urls = Array.isArray(body?.urls)
      ? (body!.urls as unknown[]).filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u.trim())).map((u) => u.trim())
      : [];
    if (!name) return c.json({ error: "频道名称不能为空" }, 400);
    if (urls.length === 0) return c.json({ error: "至少需要一个 http(s) 播放地址" }, 400);
    if (name.length > 50) return c.json({ error: "频道名称不能超过 50 字" }, 400);

    const [row] = await db
      .insert(liveChannels)
      .values({ groupId, name, urls: JSON.stringify(urls) })
      .returning();
    return c.json(channelToDto(row!), 201);
  });

  // 更新频道（改名/改地址/启停）
  router.put("/channels/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的频道 id" }, 400);
    const body = await c.req.json<{ name?: string; urls?: unknown; enabled?: boolean }>().catch(() => null);
    const patch: { name?: string; urls?: string; enabled?: boolean; updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (body?.name !== undefined) {
      const name = body.name.trim();
      if (!name) return c.json({ error: "频道名称不能为空" }, 400);
      patch.name = name;
    }
    if (body?.urls !== undefined) {
      const urls = Array.isArray(body.urls)
        ? (body.urls as unknown[])
            .filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u.trim()))
            .map((u) => u.trim())
        : [];
      if (urls.length === 0) return c.json({ error: "至少需要一个 http(s) 播放地址" }, 400);
      patch.urls = JSON.stringify(urls);
    }
    if (body?.enabled !== undefined) {
      if (typeof body.enabled !== "boolean") return c.json({ error: "启用状态必须是布尔值" }, 400);
      patch.enabled = body.enabled;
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

    const existingGroups = await loadGroups(db);
    let groupsCreated = 0;
    let channelsCreated = 0;
    let urlsMerged = 0;

    for (const g of groups) {
      let groupRow = existingGroups.find((eg) => eg.name === g.name);
      if (!groupRow) {
        const [row] = await db.insert(liveGroups).values({ name: g.name }).returning();
        groupRow = {
          id: row!.id,
          name: row!.name,
          enabled: row!.enabled,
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
            if (!merged.includes(u)) {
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

    return c.json({ groupsCreated, channelsCreated, urlsMerged, warnings });
  });

  // txt 导出（全部内容，含停用——导出给备份/分享用）
  router.get("/export-txt", async (c) => {
    const groups = await loadGroups(db);
    const txt = serializeLiveTxt(
      groups.map((g) => ({
        name: g.name,
        channels: g.channels.map((ch) => ({ name: ch.name, urls: ch.urls })),
      })),
    );
    return c.text(txt);
  });

  app.route("/api/lives", router);
}

export { buildEnabledTxt, loadGroups };
