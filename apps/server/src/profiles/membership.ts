import { eq } from "drizzle-orm";
import {
  flagItems,
  profileFlags,
  profileLiveChannels,
  profileParses,
  profileSites,
  profiles,
} from "../db/schema.js";
import type { AppDatabase } from "../db/index.js";
import type { ProfileMembers } from "@tvbox-hub/shared";

/**
 * 方案成员关系的读写。票 13 仅覆盖默认方案（slug='default'）；
 * 票 14 将扩展到全部方案与方案 CRUD。
 */

export async function getDefaultProfile(db: AppDatabase["db"]) {
  const [row] = await db.select().from(profiles).where(eq(profiles.slug, "default"));
  if (!row) throw new Error("默认方案不存在（迁移 0007 应已种子）");
  return row;
}

/** 读默认方案的成员集合（flagValues 为 flags 池的 value 数组，按池 id 序） */
export async function getDefaultMembers(
  db: AppDatabase["db"],
): Promise<ProfileMembers & { flagValues: string[] }> {
  const profile = await getDefaultProfile(db);

  const siteRows = await db
    .select({ id: profileSites.siteId })
    .from(profileSites)
    .where(eq(profileSites.profileId, profile.id));
  const channelRows = await db
    .select({ id: profileLiveChannels.channelId })
    .from(profileLiveChannels)
    .where(eq(profileLiveChannels.profileId, profile.id));
  const parseRows = await db
    .select({ id: profileParses.parseId })
    .from(profileParses)
    .where(eq(profileParses.profileId, profile.id));
  const flagRows = await db
    .select({ value: flagItems.value })
    .from(profileFlags)
    .innerJoin(flagItems, eq(profileFlags.flagItemId, flagItems.id))
    .where(eq(profileFlags.profileId, profile.id));

  return {
    siteIds: siteRows.map((r) => r.id),
    channelIds: channelRows.map((r) => r.id),
    parseIds: parseRows.map((r) => r.id),
    flagValues: flagRows.map((r) => r.value),
  };
}

/** 整体替换默认方案的站点/频道/解析器成员集合（set-replace 语义）；flags 不在此维护 */
export async function setDefaultMembers(
  db: AppDatabase["db"],
  members: ProfileMembers,
): Promise<void> {
  const profile = await getDefaultProfile(db);

  void (await db.delete(profileSites).where(eq(profileSites.profileId, profile.id)));
  if (members.siteIds.length) {
    await db
      .insert(profileSites)
      .values(members.siteIds.map((siteId) => ({ profileId: profile.id, siteId })));
  }

  void (await db.delete(profileLiveChannels).where(eq(profileLiveChannels.profileId, profile.id)));
  if (members.channelIds.length) {
    await db
      .insert(profileLiveChannels)
      .values(members.channelIds.map((channelId) => ({ profileId: profile.id, channelId })));
  }

  void (await db.delete(profileParses).where(eq(profileParses.profileId, profile.id)));
  if (members.parseIds.length) {
    await db
      .insert(profileParses)
      .values(members.parseIds.map((parseId) => ({ profileId: profile.id, parseId })));
  }
}

/** 默认方案的 flags（value 数组，按池 id 序） */
export async function getDefaultFlagValues(db: AppDatabase["db"]): Promise<string[]> {
  const profile = await getDefaultProfile(db);
  const rows = await db
    .select({ value: flagItems.value })
    .from(profileFlags)
    .innerJoin(flagItems, eq(profileFlags.flagItemId, flagItems.id))
    .where(eq(profileFlags.profileId, profile.id));
  return rows.map((r) => r.value);
}
