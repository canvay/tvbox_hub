import { asc, eq } from "drizzle-orm";
import {
  flagItems,
  profileFlags,
  profileLiveChannels,
  profileLiveSubscriptions,
  profileParses,
  profileSites,
  profiles,
} from "../db/schema.js";
import type { AppDatabase } from "../db/index.js";
import type { ProfileRow } from "../db/schema.js";
import type { ProfileMembers, SiteMemberOverride } from "@tvbox-hub/shared";

/**
 * 方案成员关系的读写（票 13 默认方案 → 票 14 泛化到全部方案）。
 * 成员端点参数可传 "default"（slug）、数字 id 或自定义 slug；
 * 数字形 slug 与 id 撞名时 id 优先（自定义 slug 建议带字母避免歧义）。
 */

/** 按成员端点参数解析方案：default → 默认方案；纯数字 → id 优先；其余 → slug */
export async function resolveProfile(
  db: AppDatabase["db"],
  key: string,
): Promise<ProfileRow | null> {
  if (key === "default") {
    const [row] = await db.select().from(profiles).where(eq(profiles.slug, "default"));
    return row ?? null;
  }
  if (/^\d+$/.test(key)) {
    const [row] = await db.select().from(profiles).where(eq(profiles.id, Number(key)));
    if (row) return row;
  }
  const [bySlug] = await db.select().from(profiles).where(eq(profiles.slug, key));
  return bySlug ?? null;
}

/** 默认方案（slug='default'，迁移 0007 种子）；缺失说明迁移未执行 */
export async function getDefaultProfile(db: AppDatabase["db"]) {
  const row = await resolveProfile(db, "default");
  if (!row) throw new Error("默认方案不存在（迁移 0007 应已种子）");
  return row;
}

/** 读方案成员集合（站点按自定义顺序，频道/解析器按池序） */
export async function getProfileMembers(
  db: AppDatabase["db"],
  profileId: number,
): Promise<ProfileMembers> {
  const siteRows = await db
    .select({
      id: profileSites.siteId,
      playerType: profileSites.playerType,
      playerUrl: profileSites.playerUrl,
      clickSelector: profileSites.clickSelector,
      searchable: profileSites.searchable,
      quickSearch: profileSites.quickSearch,
      filterable: profileSites.filterable,
      hide: profileSites.hide,
      categories: profileSites.categories,
      style: profileSites.style,
    })
    .from(profileSites)
    .where(eq(profileSites.profileId, profileId))
    // 次级按 siteId 排序，保证老数据里相同 sortOrder 的输出也稳定
    .orderBy(asc(profileSites.sortOrder), asc(profileSites.siteId));
  const channelRows = await db
    .select({ id: profileLiveChannels.channelId })
    .from(profileLiveChannels)
    .where(eq(profileLiveChannels.profileId, profileId));
  const parseRows = await db
    .select({ id: profileParses.parseId })
    .from(profileParses)
    .where(eq(profileParses.profileId, profileId));
  const subscriptionRows = await db
    .select({ id: profileLiveSubscriptions.subscriptionId, form: profileLiveSubscriptions.form })
    .from(profileLiveSubscriptions)
    .where(eq(profileLiveSubscriptions.profileId, profileId))
    .orderBy(asc(profileLiveSubscriptions.sortOrder), asc(profileLiveSubscriptions.subscriptionId));

  const siteOverrides: SiteMemberOverride[] = siteRows
    .filter((r) =>
      [
        r.searchable,
        r.quickSearch,
        r.filterable,
        r.hide,
        r.categories,
        r.style,
        r.playerType,
        r.playerUrl,
        r.clickSelector,
      ].some((v) => v !== null),
    )
    .map((r) => {
      let categories: string[] | null = null;
      if (r.categories !== null) {
        try {
          const parsed: unknown = JSON.parse(r.categories);
          if (Array.isArray(parsed)) {
            categories = parsed.filter((v): v is string => typeof v === "string");
          }
        } catch {
          // 异常数据按未设置处理
        }
      }
      return {
        siteId: r.id,
        searchable: r.searchable as 0 | 1 | null,
        quickSearch: r.quickSearch as 0 | 1 | null,
        filterable: r.filterable as 0 | 1 | null,
        hide: r.hide as 0 | 1 | null,
        categories,
        style: r.style,
        playerType: r.playerType,
        playerUrl: r.playerUrl,
        clickSelector: r.clickSelector,
      };
    });

  return {
    siteIds: siteRows.map((r) => r.id),
    channelIds: channelRows.map((r) => r.id),
    parseIds: parseRows.map((r) => r.id),
    subscriptionIds: subscriptionRows.map((r) => r.id),
    subscriptionForms: Object.fromEntries(
      subscriptionRows.map((r) => [
        r.id,
        r.form === "builtin" ? ("builtin" as const) : ("external" as const),
      ]),
    ),
    siteOverrides,
  };
}

/** 整体替换方案的站点/频道/解析器成员集合（set-replace 语义）；flags 不在此维护 */
export async function setProfileMembers(
  db: AppDatabase["db"],
  profileId: number,
  members: ProfileMembers,
): Promise<void> {
  void (await db.delete(profileSites).where(eq(profileSites.profileId, profileId)));
  if (members.siteIds.length) {
    const overrideById = new Map(
      (members.siteOverrides ?? []).map((o) => [o.siteId, o] as const),
    );
    // 按传入顺序重写 sortOrder，整体替换天然消除删除站点留下的序号空洞
    await db.insert(profileSites).values(
      members.siteIds.map((siteId, index) => {
        const o = overrideById.get(siteId);
        return {
          profileId,
          siteId,
          sortOrder: index,
          playerType: o?.playerType ?? null,
          playerUrl: o?.playerUrl ?? null,
          clickSelector: o?.clickSelector ?? null,
          searchable: o?.searchable ?? null,
          quickSearch: o?.quickSearch ?? null,
          filterable: o?.filterable ?? null,
          hide: o?.hide ?? null,
          categories: o?.categories ? JSON.stringify(o.categories) : null,
          style: o?.style ?? null,
        };
      }),
    );
  }

  void (await db.delete(profileLiveChannels).where(eq(profileLiveChannels.profileId, profileId)));
  if (members.channelIds.length) {
    await db
      .insert(profileLiveChannels)
      .values(members.channelIds.map((channelId) => ({ profileId, channelId })));
  }

  void (await db.delete(profileParses).where(eq(profileParses.profileId, profileId)));
  if (members.parseIds.length) {
    await db
      .insert(profileParses)
      .values(members.parseIds.map((parseId) => ({ profileId, parseId })));
  }

  void (
    await db
      .delete(profileLiveSubscriptions)
      .where(eq(profileLiveSubscriptions.profileId, profileId))
  );
  const subscriptionIds = members.subscriptionIds ?? [];
  if (subscriptionIds.length) {
    const forms = members.subscriptionForms ?? {};
    await db.insert(profileLiveSubscriptions).values(
      subscriptionIds.map((subscriptionId, index) => ({
        profileId,
        subscriptionId,
        sortOrder: index,
        form: forms[subscriptionId] === "builtin" ? "builtin" : "external",
      })),
    );
  }
}

/** 方案勾选的 flags（value 数组，按池 id 序） */
export async function getProfileFlagValues(
  db: AppDatabase["db"],
  profileId: number,
): Promise<string[]> {
  const rows = await db
    .select({ value: flagItems.value })
    .from(profileFlags)
    .innerJoin(flagItems, eq(profileFlags.flagItemId, flagItems.id))
    .where(eq(profileFlags.profileId, profileId))
    .orderBy(flagItems.id);
  return rows.map((r) => r.value);
}

/** 整体替换方案勾选的 flags（按 flags 池的 value）；未在池中的 value 会被拒绝（路由层校验） */
export async function setProfileFlagValues(
  db: AppDatabase["db"],
  profileId: number,
  values: string[],
): Promise<void> {
  void (await db.delete(profileFlags).where(eq(profileFlags.profileId, profileId)));
  if (!values.length) return;
  const poolRows = await db.select().from(flagItems);
  const byValue = new Map(poolRows.map((r) => [r.value, r.id] as const));
  const pairs = values
    .map((value) => ({ profileId, flagItemId: byValue.get(value) }))
    .filter((p): p is { profileId: number; flagItemId: number } => p.flagItemId !== undefined);
  if (pairs.length) {
    await db.insert(profileFlags).values(pairs);
  }
}

/* ------------------------------------------------------------------ */
/* 默认方案便捷封装（config-versions / 旧测试仍在使用）                   */
/* ------------------------------------------------------------------ */

/** 读默认方案成员集合 + flags（票 13 形状，向后兼容） */
export async function getDefaultMembers(
  db: AppDatabase["db"],
): Promise<ProfileMembers & { flagValues: string[] }> {
  const profile = await getDefaultProfile(db);
  return {
    ...(await getProfileMembers(db, profile.id)),
    flagValues: await getProfileFlagValues(db, profile.id),
  };
}

/** 整体替换默认方案成员集合 */
export async function setDefaultMembers(
  db: AppDatabase["db"],
  members: ProfileMembers,
): Promise<void> {
  const profile = await getDefaultProfile(db);
  await setProfileMembers(db, profile.id, members);
}

/** 默认方案的 flags */
export async function getDefaultFlagValues(db: AppDatabase["db"]): Promise<string[]> {
  const profile = await getDefaultProfile(db);
  return getProfileFlagValues(db, profile.id);
}
