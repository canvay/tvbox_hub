import { asc, eq, inArray } from "drizzle-orm";
import {
  buildRepoConfig,
  joinGroupName,
  serializeLiveLine,
  type SiteType,
  type TvboxLiveBuiltin,
  type TvboxLiveEntry,
  type TvboxRepoConfig,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import {
  liveSubscriptionGroups,
  liveSubscriptions,
  parses,
  profiles,
  resourceSites,
  sites,
  wallpapers,
} from "../db/schema.js";
import { getProfileFlagValues, getProfileMembers } from "./membership.js";
import { buildTxtFromGroups, loadGroups } from "../routes/lives.js";
import { loadJarAddresses } from "./jar-address.js";

/** 按方案的订阅成员顺序取所有频道组 id（用于方案的 .txt 直播输出） */
async function profileSubscriptionGroupIds(
  db: AppDatabase["db"],
  subscriptionIds: number[],
): Promise<number[]> {
  if (subscriptionIds.length === 0) return [];
  const links = await db
    .select({
      subscriptionId: liveSubscriptionGroups.subscriptionId,
      groupId: liveSubscriptionGroups.groupId,
    })
    .from(liveSubscriptionGroups)
    .where(inArray(liveSubscriptionGroups.subscriptionId, subscriptionIds))
    .orderBy(asc(liveSubscriptionGroups.sortOrder), asc(liveSubscriptionGroups.groupId));
  return subscriptionIds.flatMap((id) =>
    links.filter((l) => l.subscriptionId === id).map((l) => l.groupId),
  );
}

/** 方案直播 TXT：完全由订阅成员驱动，按订阅内的组顺序输出 */
export async function buildTxtForProfile(
  db: AppDatabase["db"],
  profileId: number,
): Promise<string> {
  const members = await getProfileMembers(db, profileId);
  const groupIds = await profileSubscriptionGroupIds(db, members.subscriptionIds ?? []);
  return buildTxtFromGroups(db, groupIds);
}

/** 按方案成员里的订阅构建 lives：外链形式给订阅地址，内置形式展开组/频道 */
async function buildLivesFromSubscriptions(
  db: AppDatabase["db"],
  members: Awaited<ReturnType<typeof getProfileMembers>>,
  baseUrl: string,
): Promise<TvboxLiveEntry[]> {
  const subscriptionIds = members.subscriptionIds ?? [];
  if (subscriptionIds.length === 0) return [];
  const rows = await db
    .select()
    .from(liveSubscriptions)
    .where(inArray(liveSubscriptions.id, subscriptionIds));
  const subById = new Map(rows.map((s) => [s.id, s] as const));
  const groups = await loadGroups(db);
  const groupById = new Map(groups.map((g) => [g.id, g] as const));
  const links = await db
    .select()
    .from(liveSubscriptionGroups)
    .where(inArray(liveSubscriptionGroups.subscriptionId, subscriptionIds))
    .orderBy(asc(liveSubscriptionGroups.sortOrder), asc(liveSubscriptionGroups.groupId));

  const result: TvboxLiveEntry[] = [];
  const builtinByName = new Map<string, TvboxLiveBuiltin>();

  for (const subId of subscriptionIds) {
    const sub = subById.get(subId);
    if (!sub) continue;
    // 空订阅不输出 lives 项：避免全新安装的默认订阅产生一条空地址
    if (!links.some((l) => l.subscriptionId === subId)) continue;
    const form = members.subscriptionForms?.[subId] ?? "external";
    if (form === "external") {
      result.push({
        name: sub.name,
        type: 0,
        // 默认订阅对外地址固定为方案自己的 live.txt（电视端零感知）
        url:
          sub.slug === "default" ? baseUrl : new URL(`/api/live/s/${sub.slug}.txt`, baseUrl).href,
        ...(sub.epg ? { epg: sub.epg } : {}),
        ...(sub.playerType != null ? { playerType: sub.playerType } : {}),
      });
      continue;
    }
    for (const link of links.filter((l) => l.subscriptionId === subId)) {
      const g = groupById.get(link.groupId);
      if (!g) continue;
      const channels = g.channels.map((ch) => ({
        name: ch.name,
        urls: ch.urls.map(serializeLiveLine),
      }));
      if (channels.length === 0) continue;
      const groupName = joinGroupName(g.name, g.password ?? undefined);
      const existing = builtinByName.get(groupName);
      if (existing) {
        for (const ch of channels) {
          const target = existing.channels.find((c) => c.name === ch.name);
          if (!target) {
            existing.channels.push(ch);
          } else {
            for (const u of ch.urls) {
              if (!target.urls.includes(u)) target.urls.push(u);
            }
          }
        }
      } else {
        const entry: TvboxLiveBuiltin = { group: groupName, channels };
        builtinByName.set(groupName, entry);
        result.push(entry);
      }
    }
  }
  return result;
}

/**
 * 渲染一个方案的单仓配置（票 14：默认方案与自定义方案共用同一渲染逻辑）。
 * 内容 = 方案成员站点/直播频道/解析器 + 该方案的 flags 多选/wallpaper 单选/spider 单选。
 * lives 指向该方案自己的 live txt 地址（调用方按默认/自定义传入完整 URL）。
 */
export async function renderRepoConfig(
  db: AppDatabase["db"],
  opts: { profileId: number; liveTxtUrl: string },
): Promise<TvboxRepoConfig> {
  const members = await getProfileMembers(db, opts.profileId);

  // 站点按方案中的自定义顺序输出（缺失的站点跳过）；解析器仍按池 id 升序
  const allSiteRows = members.siteIds.length
    ? await db.select().from(sites).where(inArray(sites.id, members.siteIds))
    : [];
  const siteById = new Map(allSiteRows.map((r) => [r.id, r] as const));
  const siteRows = members.siteIds.flatMap((id) => {
    const row = siteById.get(id);
    return row ? [row] : [];
  });
  const parseRows = members.parseIds.length
    ? await db
        .select()
        .from(parses)
        .where(inArray(parses.id, members.parseIds))
        .orderBy(asc(parses.id))
    : [];

  const lives: TvboxLiveEntry[] = await buildLivesFromSubscriptions(db, members, opts.liveTxtUrl);

  const flags = await getProfileFlagValues(db, opts.profileId);

  // wallpaper/spider 单选引用设置项池，未设置时不输出该字段
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, opts.profileId));
  const wallpaperUrl = profile?.wallpaperId
    ? (
        await db
          .select({ url: wallpapers.url })
          .from(wallpapers)
          .where(eq(wallpapers.id, profile.wallpaperId))
      )[0]?.url
    : undefined;
  // 顶层 spider 与 Java 接口 jar 都由 Jar 包绑定取地址（含回拼后缀）
  const boundJarAddresses = await loadJarAddresses(db, [
    profile?.spiderId ?? null,
    ...siteRows.map((r) => r.jarId ?? null),
  ]);
  const spiderUrl = profile?.spiderId
    ? (boundJarAddresses.get(profile.spiderId) ?? "")
    : "";

  const overrideById = new Map(
    (members.siteOverrides ?? []).map((o) => [o.siteId, o] as const),
  );

  // 关联站点的接口以站点名对外展示；未关联的接口保留自身名称。
  const linkedSiteIds = [...new Set(siteRows.map((r) => r.siteId).filter((id): id is number => id !== null))];
  const siteNameById = linkedSiteIds.length
    ? new Map(
        (
          await db
            .select({ id: resourceSites.id, name: resourceSites.name })
            .from(resourceSites)
            .where(inArray(resourceSites.id, linkedSiteIds))
        ).map((r) => [r.id, r.name] as const),
      )
    : new Map<number, string>();

  return buildRepoConfig({
    sites: siteRows.map((r) => {
      const o = overrideById.get(r.id);
      return {
        id: r.id,
        name: r.siteId ? (siteNameById.get(r.siteId) ?? r.name) : r.name,
        type: r.type as SiteType,
        url: r.url,
        ext: r.ext,
        // Java 接口绑定的 Jar 与方案顶层 spider 同包时，顶层已覆盖，接口不再重复输出 jar
        jar:
          r.jarId && r.jarId !== profile?.spiderId
            ? (boundJarAddresses.get(r.jarId) ?? null)
            : null,
        categories: o?.categories ?? undefined,
        style: o?.style ?? undefined,
        searchable: o?.searchable ?? undefined,
        quickSearch: o?.quickSearch ?? undefined,
        filterable: o?.filterable ?? undefined,
        hide: o?.hide ?? undefined,
        playerType: o?.playerType ?? undefined,
        playerUrl: o?.playerUrl ?? undefined,
        clickSelector: o?.clickSelector ?? undefined,
      };
    }),
    lives,
    parses: parseRows.map((p) => ({ name: p.name, type: p.type, url: p.url })),
    flags,
    wallpaper: wallpaperUrl,
    spider: spiderUrl,
  });
}
