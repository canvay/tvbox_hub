import { Hono } from "hono";
import { asc, eq, inArray } from "drizzle-orm";
import { validateLiveSubscriptionSlug, type LiveSubscription } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { liveGroups, liveSubscriptionGroups, liveSubscriptions } from "../db/schema.js";

async function loadAll(db: AppDatabase["db"]): Promise<LiveSubscription[]> {
  const rows = await db.select().from(liveSubscriptions).orderBy(asc(liveSubscriptions.id));
  if (rows.length === 0) return [];
  const links = await db
    .select()
    .from(liveSubscriptionGroups)
    .orderBy(asc(liveSubscriptionGroups.sortOrder), asc(liveSubscriptionGroups.groupId));
  const groups = await db.select().from(liveGroups).orderBy(asc(liveGroups.id));
  const groupById = new Map(groups.map((g) => [g.id, g] as const));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    ...(r.epg ? { epg: r.epg } : {}),
    ...(r.playerType != null ? { playerType: r.playerType } : {}),
    groups: links
      .filter((l) => l.subscriptionId === r.id)
      .flatMap((l) => {
        const g = groupById.get(l.groupId);
        return g
          ? [
              {
                id: g.id,
                name: g.name,
                ...(g.password ? { password: g.password } : {}),
                sortOrder: l.sortOrder,
              },
            ]
          : [];
      }),
  }));
}

async function findOne(db: AppDatabase["db"], id: number): Promise<LiveSubscription | null> {
  return (await loadAll(db)).find((s) => s.id === id) ?? null;
}

/**
 * 直播订阅管理路由（/api/live-subscriptions/*，受登录保护）：
 * 订阅 CRUD、订阅与频道组的多对多成员（数组顺序即展示顺序）。
 * 对外 TXT 订阅地址 /api/live/s/{slug}.txt 在 app.ts（公开）。
 */
export function registerLiveSubscriptionRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  const isIdArray = (a: unknown): a is number[] =>
    Array.isArray(a) &&
    a.every((n) => Number.isInteger(n) && (n as number) > 0) &&
    new Set(a).size === a.length;

  router.get("/", async (c) => {
    return c.json({ items: await loadAll(db) });
  });

  router.post("/", async (c) => {
    const body = await c.req
      .json<{ name?: string; slug?: string; epg?: string; playerType?: number }>()
      .catch(() => null);
    const name = body?.name?.trim();
    const slug = body?.slug?.trim();
    if (!name) return c.json({ error: "订阅名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "订阅名称不能超过 50 字" }, 400);
    const slugError = validateLiveSubscriptionSlug(slug ?? "");
    if (slugError) return c.json({ error: slugError }, 400);
    if (body?.epg != null && typeof body.epg !== "string") {
      return c.json({ error: "epg 必须是字符串" }, 400);
    }
    if (body?.playerType != null && !Number.isInteger(body.playerType)) {
      return c.json({ error: "playerType 必须是整数" }, 400);
    }
    const [dupe] = await db
      .select()
      .from(liveSubscriptions)
      .where(eq(liveSubscriptions.slug, slug!));
    if (dupe) return c.json({ error: `slug "${slug}" 已被其他订阅使用` }, 409);

    const [row] = await db
      .insert(liveSubscriptions)
      .values({
        name,
        slug: slug!,
        epg: body?.epg?.trim() || null,
        playerType: body?.playerType ?? null,
      })
      .returning();
    return c.json(
      {
        id: row!.id,
        name: row!.name,
        slug: row!.slug,
        ...(row!.epg ? { epg: row!.epg } : {}),
        ...(row!.playerType != null ? { playerType: row!.playerType } : {}),
        groups: [],
      },
      201,
    );
  });

  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的订阅 id" }, 400);
    const current = await findOne(db, id);
    if (!current) return c.json({ error: "订阅不存在" }, 404);

    const body = await c.req
      .json<{ name?: string; slug?: string; epg?: string | null; playerType?: number | null }>()
      .catch(() => null);
    if (body?.slug !== undefined && body.slug !== current.slug) {
      return c.json({ error: "slug 创建后不可修改（订阅地址会失效）" }, 400);
    }
    const patch: {
      name?: string;
      epg?: string | null;
      playerType?: number | null;
      updatedAt: Date;
    } = { updatedAt: new Date() };
    if (body?.name !== undefined) {
      const name = body.name.trim();
      if (!name) return c.json({ error: "订阅名称不能为空" }, 400);
      if (name.length > 50) return c.json({ error: "订阅名称不能超过 50 字" }, 400);
      patch.name = name;
    }
    if (body?.epg !== undefined) {
      if (body.epg != null && typeof body.epg !== "string") {
        return c.json({ error: "epg 必须是字符串或 null" }, 400);
      }
      patch.epg = body.epg?.trim() || null;
    }
    if (body?.playerType !== undefined) {
      if (body.playerType != null && !Number.isInteger(body.playerType)) {
        return c.json({ error: "playerType 必须是整数或 null" }, 400);
      }
      patch.playerType = body.playerType ?? null;
    }
    await db.update(liveSubscriptions).set(patch).where(eq(liveSubscriptions.id, id));
    return c.json(await findOne(db, id));
  });

  router.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的订阅 id" }, 400);
    const [current] = await db.select().from(liveSubscriptions).where(eq(liveSubscriptions.id, id));
    if (!current) return c.json({ error: "订阅不存在" }, 404);
    if (current.slug === "default") {
      return c.json({ error: "默认订阅不可删除" }, 400);
    }
    await db.delete(liveSubscriptions).where(eq(liveSubscriptions.id, id));
    return c.json({ ok: true });
  });

  // 成员读取：groupIds 按展示顺序
  router.get("/:id/groups", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的订阅 id" }, 400);
    const sub = await findOne(db, id);
    if (!sub) return c.json({ error: "订阅不存在" }, 404);
    return c.json({ groupIds: sub.groups.map((g) => g.id), groups: sub.groups });
  });

  // 成员整体替换：数组顺序即 sortOrder
  router.put("/:id/groups", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的订阅 id" }, 400);
    const sub = await findOne(db, id);
    if (!sub) return c.json({ error: "订阅不存在" }, 404);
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
      if (missing.length) return c.json({ error: `频道组不存在：${missing.join("、")}` }, 400);
    }
    await db.delete(liveSubscriptionGroups).where(eq(liveSubscriptionGroups.subscriptionId, id));
    if (groupIds.length) {
      await db.insert(liveSubscriptionGroups).values(
        groupIds.map((groupId, index) => ({
          subscriptionId: id,
          groupId,
          sortOrder: index,
        })),
      );
    }
    const updated = await findOne(db, id);
    return c.json({ groupIds: updated!.groups.map((g) => g.id), groups: updated!.groups });
  });

  app.route("/api/live-subscriptions", router);
}
