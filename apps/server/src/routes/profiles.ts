import { Hono } from "hono";
import { asc, eq, inArray } from "drizzle-orm";
import { validateProfileSlug } from "@tvbox-hub/shared";
import {
  resolveProfile,
  getProfileMembers,
  setProfileMembers,
  getProfileFlagValues,
  setProfileFlagValues,
} from "../profiles/membership.js";
import type { AppDatabase } from "../db/index.js";
import {
  externalLiveSources,
  flagItems,
  liveGroups,
  liveSubscriptions,
  profiles,
  resourceSites,
  sites,
  spiderJars,
  wallpapers,
} from "../db/schema.js";
import type { ProfileMembers } from "@tvbox-hub/shared";

/**
 * 方案管理路由（/api/profiles/*，受登录保护）：
 * - 方案 CRUD（slug 校验见 shared/validateProfileSlug；slug 创建后不可改——TVBox 配置地址会失效）
 * - 成员读写：/default/members 兼容票 13 形状；自定义方案传数字 id 或 slug
 * - flags/wallpaper/spider 搭配：PUT /:id（flags 按 flags 池 value，池管理在票 16）
 * 输出侧（/api/config/repo.json、/api/config/p/{slug}.json|.txt）在 app.ts。
 */
export function registerProfileRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  // 顺序按数组位置生效，重复 id 既无意义又会撞成员表主键，统一在边界拒绝
  const isIdArray = (a: unknown) =>
    Array.isArray(a) &&
    a.every((n) => Number.isInteger(n) && n > 0) &&
    new Set(a).size === a.length;

  // 设置项池只读选项（方案编辑器的搭配区用；池的增删改在票 16 的「配置设置」页）
  router.get("/pool-options", async (c) => {
    const flags = await db.select().from(flagItems).orderBy(asc(flagItems.id));
    const wpRows = await db.select().from(wallpapers).orderBy(asc(wallpapers.id));
    const jarRows = await db.select().from(spiderJars).orderBy(asc(spiderJars.id));
    const subRows = await db.select().from(liveSubscriptions).orderBy(asc(liveSubscriptions.id));
    return c.json({
      flagValues: flags.map((f) => f.value),
      wallpapers: wpRows.map((w) => ({ id: w.id, name: w.name, url: w.url })),
      spiderJars: jarRows.map((j) => ({ id: j.id, name: j.name, url: j.url })),
      subscriptions: subRows.map((s) => ({
        id: s.id,
        name: s.name,
        slug: s.slug,
        groups: [],
      })),
    });
  });

  // 方案列表（按创建序，默认方案在最前）
  router.get("/", async (c) => {
    const rows = await db.select().from(profiles).orderBy(asc(profiles.id));
    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        wallpaperId: r.wallpaperId,
        spiderId: r.spiderId,
      })),
    });
  });

  // 新建方案
  router.post("/", async (c) => {
    const body = await c.req.json<{ name?: string; slug?: string }>().catch(() => null);
    const name = body?.name?.trim();
    const slug = body?.slug?.trim();
    if (!name) return c.json({ error: "方案名称不能为空" }, 400);
    if (name.length > 50) return c.json({ error: "方案名称不能超过 50 字" }, 400);
    const slugError = validateProfileSlug(slug ?? "");
    if (slugError) return c.json({ error: slugError }, 400);

    const [dupe] = await db.select().from(profiles).where(eq(profiles.slug, slug!));
    if (dupe) return c.json({ error: `slug "${slug}" 已被其他方案使用` }, 409);

    const [row] = await db.insert(profiles).values({ name, slug: slug! }).returning();
    return c.json(
      { id: row!.id, name: row!.name, slug: row!.slug, wallpaperId: null, spiderId: null },
      201,
    );
  });

  // 更新方案：改名 / flags 多选 / wallpaper、spider 单选（slug 不可改；id 或 slug 寻址）
  router.put("/:key", async (c) => {
    const row = await resolveProfile(db, c.req.param("key"));
    if (!row) return c.json({ error: "方案不存在" }, 404);
    const id = row.id;

    const body = await c.req
      .json<{
        name?: string;
        slug?: string;
        flagValues?: unknown;
        wallpaperId?: unknown;
        spiderId?: unknown;
      }>()
      .catch(() => null);

    if (body?.slug !== undefined && body.slug !== row.slug) {
      return c.json({ error: "slug 创建后不可修改（TVBox 配置地址会失效）" }, 400);
    }

    const patch: { name?: string; wallpaperId?: number | null; spiderId?: number | null } = {};

    if (body?.name !== undefined) {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) return c.json({ error: "方案名称不能为空" }, 400);
      if (name.length > 50) return c.json({ error: "方案名称不能超过 50 字" }, 400);
      patch.name = name;
    }

    if (body?.wallpaperId !== undefined) {
      // null = 取消单选；数字必须指向池中存在的条目
      if (body.wallpaperId === null) {
        patch.wallpaperId = null;
      } else if (Number.isInteger(body.wallpaperId) && (body.wallpaperId as number) > 0) {
        const [wp] = await db
          .select()
          .from(wallpapers)
          .where(eq(wallpapers.id, body.wallpaperId as number));
        if (!wp) return c.json({ error: "指定的壁纸不存在" }, 400);
        patch.wallpaperId = body.wallpaperId as number;
      } else {
        return c.json({ error: "wallpaperId 必须是正整数或 null" }, 400);
      }
    }

    if (body?.spiderId !== undefined) {
      if (body.spiderId === null) {
        patch.spiderId = null;
      } else if (Number.isInteger(body.spiderId) && (body.spiderId as number) > 0) {
        const [jar] = await db
          .select()
          .from(spiderJars)
          .where(eq(spiderJars.id, body.spiderId as number));
        if (!jar) return c.json({ error: "指定的 spider jar 不存在" }, 400);
        patch.spiderId = body.spiderId as number;
      } else {
        return c.json({ error: "spiderId 必须是正整数或 null" }, 400);
      }
    }

    if (Object.keys(patch).length) {
      await db.update(profiles).set(patch).where(eq(profiles.id, id));
    }

    // flags 多选（按池 value 集合，set-replace）；默认方案同样走这里（票 16 池页维护）
    if (body?.flagValues !== undefined) {
      const values = body.flagValues;
      if (
        !Array.isArray(values) ||
        values.some((v) => typeof v !== "string" || !v.trim() || v !== v.trim())
      ) {
        return c.json({ error: "flagValues 必须是非空字符串数组" }, 400);
      }
      const poolRows = await db.select().from(flagItems);
      const pool = new Set(poolRows.map((r) => r.value));
      const unknown = values.filter((v) => !pool.has(v));
      if (unknown.length) {
        return c.json({ error: `flags 池中不存在：${unknown.join("、")}` }, 400);
      }
      await setProfileFlagValues(db, id, values as string[]);
    }

    const flagValues = await getProfileFlagValues(db, id);
    const [updated] = await db.select().from(profiles).where(eq(profiles.id, id));
    return c.json({
      id: updated!.id,
      name: updated!.name,
      slug: updated!.slug,
      wallpaperId: updated!.wallpaperId,
      spiderId: updated!.spiderId,
      flagValues,
    });
  });

  // 删除方案（默认方案不可删；成员关系随方案级联清理；id 或 slug 寻址）
  router.delete("/:key", async (c) => {
    const row = await resolveProfile(db, c.req.param("key"));
    if (!row) return c.json({ error: "方案不存在" }, 404);
    if (row.slug === "default") {
      return c.json({ error: "默认方案不可删除" }, 400);
    }
    await db.delete(profiles).where(eq(profiles.id, row.id));
    return c.json({ ok: true });
  });

  // 成员集合读取（default 兼容票 13；自定义方案传数字 id 或 slug）——含勾选的 flags
  router.get("/:key/members", async (c) => {
    const profile = await resolveProfile(db, c.req.param("key"));
    if (!profile) return c.json({ error: "方案不存在" }, 404);
    const members = await getProfileMembers(db, profile.id);
    const flagValues = await getProfileFlagValues(db, profile.id);
    return c.json({ ...members, flagValues });
  });

  // 成员集合整体替换（set-replace；flags 不在此维护，走 PUT /:id）
  router.put("/:key/members", async (c) => {
    const profile = await resolveProfile(db, c.req.param("key"));
    if (!profile) return c.json({ error: "方案不存在" }, 404);
    const body = await c.req.json<Partial<ProfileMembers>>().catch(() => null);
    const siteIds = body?.siteIds ?? [];
    const parseIds = body?.parseIds ?? [];
    if (!isIdArray(siteIds) || !isIdArray(parseIds)) {
      return c.json({ error: "成员集合必须是不重复的正整数 id 数组" }, 400);
    }

    // 统一直播成员：kind 决定引用哪张实体表；同一 (kind,id) 不可重复
    const liveMembers = body?.liveMembers ?? [];
    if (!Array.isArray(liveMembers)) {
      return c.json({ error: "liveMembers 必须是数组" }, 400);
    }
    {
      const seen = new Set<string>();
      const idsByKind: Record<"group" | "external" | "subscription", number[]> = {
        group: [],
        external: [],
        subscription: [],
      };
      for (const m of liveMembers) {
        if (
          !m ||
          (m.kind !== "group" && m.kind !== "external" && m.kind !== "subscription") ||
          !Number.isInteger(m.id) ||
          m.id <= 0
        ) {
          return c.json({ error: "liveMembers 每项必须是 { kind, id } 且 id 为正整数" }, 400);
        }
        if (m.form !== undefined && m.form !== "builtin" && m.form !== "external") {
          return c.json({ error: "liveMembers 的 form 只能是 builtin 或 external" }, 400);
        }
        const key = `${m.kind}:${m.id}`;
        if (seen.has(key)) {
          return c.json({ error: `直播成员重复：${key}` }, 400);
        }
        seen.add(key);
        idsByKind[m.kind].push(m.id);
      }
      if (idsByKind.group.length) {
        const rows = await db
          .select({ id: liveGroups.id })
          .from(liveGroups)
          .where(inArray(liveGroups.id, idsByKind.group));
        const found = new Set(rows.map((r) => r.id));
        const missing = idsByKind.group.filter((id) => !found.has(id));
        if (missing.length) return c.json({ error: `频道组不存在：${missing.join("、")}` }, 400);
      }
      if (idsByKind.external.length) {
        const rows = await db
          .select({ id: externalLiveSources.id })
          .from(externalLiveSources)
          .where(inArray(externalLiveSources.id, idsByKind.external));
        const found = new Set(rows.map((r) => r.id));
        const missing = idsByKind.external.filter((id) => !found.has(id));
        if (missing.length)
          return c.json({ error: `外部直播源不存在：${missing.join("、")}` }, 400);
      }
      if (idsByKind.subscription.length) {
        const rows = await db
          .select({ id: liveSubscriptions.id })
          .from(liveSubscriptions)
          .where(inArray(liveSubscriptions.id, idsByKind.subscription));
        const found = new Set(rows.map((r) => r.id));
        const missing = idsByKind.subscription.filter((id) => !found.has(id));
        if (missing.length) return c.json({ error: `直播订阅不存在：${missing.join("、")}` }, 400);
      }
    }

    // 一个真实站点只能以一个接口进入同一方案（未关联站点的接口不受此限）
    if (siteIds.length) {
      const rows = await db
        .select({ id: sites.id, siteId: sites.siteId })
        .from(sites)
        .where(inArray(sites.id, siteIds));
      const byId = new Map(rows.map((r) => [r.id, r]));
      const missing = siteIds.filter((id) => !byId.has(id));
      if (missing.length) {
        return c.json({ error: `站点接口不存在：${missing.join("、")}` }, 400);
      }
      const seen = new Set<number>();
      for (const id of siteIds) {
        const siteId = byId.get(id)!.siteId;
        if (siteId === null) continue;
        if (seen.has(siteId)) {
          const [resourceSite] = await db
            .select({ name: resourceSites.name })
            .from(resourceSites)
            .where(eq(resourceSites.id, siteId));
          return c.json(
            { error: `同一站点「${resourceSite?.name ?? siteId}」只能选择一个接口` },
            400,
          );
        }
        seen.add(siteId);
      }
    }

    // 展示/播放覆盖：仅可作用于成员站点，字段留空表示继承默认值
    const overrides = body?.siteOverrides ?? [];
    const validPlayerTypes = [-1, 0, 1, 2, 10];
    const CATEGORY_MAX_COUNT = 20;
    const CATEGORY_MAX_LENGTH = 30;
    const STYLE_MAX = 100;
    if (!Array.isArray(overrides)) {
      return c.json({ error: "siteOverrides 必须是数组" }, 400);
    }
    const siteIdSet = new Set(siteIds);
    for (const o of overrides) {
      if (!o || !Number.isInteger(o.siteId) || !siteIdSet.has(o.siteId)) {
        return c.json({ error: "覆盖的 siteId 必须是当前成员站点" }, 400);
      }
      for (const key of ["searchable", "quickSearch", "filterable", "hide"] as const) {
        const value = o[key];
        if (value != null && value !== 0 && value !== 1) {
          return c.json({ error: `${key} 必须是 0、1 或 null` }, 400);
        }
      }
      if (o.categories != null) {
        if (!Array.isArray(o.categories)) {
          return c.json({ error: "categories 必须是字符串数组或 null" }, 400);
        }
        if (o.categories.length > CATEGORY_MAX_COUNT) {
          return c.json({ error: `分类最多 ${CATEGORY_MAX_COUNT} 个` }, 400);
        }
        if (
          o.categories.some(
            (v) => typeof v !== "string" || v.trim().length === 0 || v.length > CATEGORY_MAX_LENGTH,
          )
        ) {
          return c.json({ error: `分类必须是 1~${CATEGORY_MAX_LENGTH} 字的非空字符串` }, 400);
        }
      }
      if (o.style != null && (typeof o.style !== "string" || o.style.length > STYLE_MAX)) {
        return c.json({ error: `style 必须是字符串或 null，且不超过 ${STYLE_MAX} 字` }, 400);
      }
      if (o.playerType != null && !validPlayerTypes.includes(o.playerType)) {
        return c.json({ error: "playerType 必须是 -1/0/1/2/10 之一" }, 400);
      }
      for (const field of ["playerUrl", "clickSelector"] as const) {
        const value = o[field];
        if (value != null && (typeof value !== "string" || value.length > 500)) {
          return c.json({ error: `${field} 必须是字符串且不超过 500 字` }, 400);
        }
      }
    }

    await setProfileMembers(db, profile.id, {
      siteIds,
      parseIds,
      liveMembers,
      siteOverrides: overrides,
    });
    const members = await getProfileMembers(db, profile.id);
    const flagValues = await getProfileFlagValues(db, profile.id);
    return c.json({ ...members, flagValues });
  });

  app.route("/api/profiles", router);
}
