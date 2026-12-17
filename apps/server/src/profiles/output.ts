import { asc, eq, inArray } from "drizzle-orm";
import {
  buildRepoConfig,
  joinGroupName,
  serializeLiveLine,
  type ProfileLiveMember,
  type ProfileMembers,
  type SiteType,
  type TvboxLiveBuiltin,
  type TvboxLiveEntry,
  type TvboxRepoConfig,
} from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import {
  externalLiveSources,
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

/** 防御非法 kind（异常数据跳过该成员，不让配置生成失败） */
function validLiveMembers(members: ProfileMembers): ProfileLiveMember[] {
  return (members.liveMembers ?? []).filter(
    (m) => m && (m.kind === "group" || m.kind === "external" || m.kind === "subscription"),
  );
}

/** 内置形式的订阅 → 其频道组 id（按订阅内 sortOrder） */
async function builtinSubscriptionGroupMap(
  db: AppDatabase["db"],
  subscriptionIds: number[],
): Promise<Map<number, number[]>> {
  const result = new Map<number, number[]>();
  if (!subscriptionIds.length) return result;
  const links = await db
    .select({
      subscriptionId: liveSubscriptionGroups.subscriptionId,
      groupId: liveSubscriptionGroups.groupId,
    })
    .from(liveSubscriptionGroups)
    .where(inArray(liveSubscriptionGroups.subscriptionId, subscriptionIds))
    .orderBy(asc(liveSubscriptionGroups.sortOrder), asc(liveSubscriptionGroups.groupId));
  for (const id of subscriptionIds) {
    result.set(
      id,
      links.filter((l) => l.subscriptionId === id).map((l) => l.groupId),
    );
  }
  return result;
}

/** 按方案直播成员顺序取所有应进入 live.txt 的频道组 id */
async function profileLiveGroupIds(
  db: AppDatabase["db"],
  liveMembers: ProfileLiveMember[],
): Promise<number[]> {
  const builtinSubIds = [
    ...new Set(
      liveMembers
        .filter((m) => m.kind === "subscription" && m.form === "builtin")
        .map((m) => m.id),
    ),
  ];
  const subGroups = await builtinSubscriptionGroupMap(db, builtinSubIds);
  const result: number[] = [];
  for (const m of liveMembers) {
    if (m.kind === "group") {
      result.push(m.id);
    } else if (m.kind === "subscription" && m.form === "builtin") {
      result.push(...(subGroups.get(m.id) ?? []));
    }
  }
  return result;
}

/** 方案直播 TXT：按成员顺序收集频道组成员频道与内置订阅的组频道 */
export async function buildTxtForProfile(
  db: AppDatabase["db"],
  profileId: number,
): Promise<string> {
  const members = await getProfileMembers(db, profileId);
  const groupIds = await profileLiveGroupIds(db, validLiveMembers(members));
  return buildTxtFromGroups(db, groupIds);
}

/**
 * 按方案直播成员构建 lives：
 * - 频道组 → 内置 `{group, channels}`
 * - 外部直播源 → 外链条目 `{name, type, url, epg?, playerType?}`
 * - 直播方案（订阅）→ 外链地址或内置展开，与既有规则一致
 */
async function buildLivesFromMembers(
  db: AppDatabase["db"],
  members: ProfileMembers,
  baseUrl: string,
): Promise<TvboxLiveEntry[]> {
  const liveMembers = validLiveMembers(members);
  if (!liveMembers.length) return [];

  const groupIds = [...new Set(liveMembers.filter((m) => m.kind === "group").map((m) => m.id))];
  const subIds = [
    ...new Set(liveMembers.filter((m) => m.kind === "subscription").map((m) => m.id)),
  ];
  const externalIds = [
    ...new Set(liveMembers.filter((m) => m.kind === "external").map((m) => m.id)),
  ];

  const [allGroups, subRows, externalRows, links] = await Promise.all([
    loadGroups(db),
    subIds.length
      ? db.select().from(liveSubscriptions).where(inArray(liveSubscriptions.id, subIds))
      : Promise.resolve([]),
    externalIds.length
      ? db.select().from(externalLiveSources).where(inArray(externalLiveSources.id, externalIds))
      : Promise.resolve([]),
    subIds.length
      ? db
          .select()
          .from(liveSubscriptionGroups)
          .where(inArray(liveSubscriptionGroups.subscriptionId, subIds))
          .orderBy(asc(liveSubscriptionGroups.sortOrder), asc(liveSubscriptionGroups.groupId))
      : Promise.resolve([]),
  ]);

  const groupById = new Map(allGroups.map((g) => [g.id, g] as const));
  const subById = new Map(subRows.map((s) => [s.id, s] as const));
  const externalById = new Map(externalRows.map((s) => [s.id, s] as const));

  const result: TvboxLiveEntry[] = [];
  const builtinByName = new Map<string, TvboxLiveBuiltin>();
  const appendBuiltinGroup = (groupId: number) => {
    const g = groupById.get(groupId);
    if (!g) return;
    const channels = g.channels.map((ch) => ({
      name: ch.name,
      urls: ch.urls.map(serializeLiveLine),
    }));
    if (channels.length === 0) return;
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
  };

  for (const m of liveMembers) {
    if (m.kind === "group") {
      appendBuiltinGroup(m.id);
      continue;
    }
    if (m.kind === "external") {
      const source = externalById.get(m.id);
      if (!source) continue;
      result.push({
        name: source.name,
        type: Number(source.type ?? 0) || 0,
        url: source.url,
        ...(source.epg ? { epg: source.epg } : {}),
        ...(source.playerType != null ? { playerType: source.playerType } : {}),
      });
      continue;
    }
    const sub = subById.get(m.id);
    if (!sub) continue;
    const subLinks = links.filter((l) => l.subscriptionId === m.id);
    if (!subLinks.length) continue;
    const form = m.form ?? "external";
    if (form === "external") {
      result.push({
        name: sub.name,
        type: 0,
        // 默认订阅对外地址固定为方案自己的 live.txt（电视端零感知）
        url: sub.slug === "default" ? baseUrl : new URL(`/api/live/s/${sub.slug}.txt`, baseUrl).href,
        ...(sub.epg ? { epg: sub.epg } : {}),
        ...(sub.playerType != null ? { playerType: sub.playerType } : {}),
      });
      continue;
    }
    for (const link of subLinks) appendBuiltinGroup(link.groupId);
  }
  return result;
}

/**
 * 渲染一个方案的单仓配置（票 14：默认方案与自定义方案共用同一渲染逻辑）。
 * 内容 = 方案成员站点/直播成员/解析器 + 该方案的 flags/壁纸/spider。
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

  const lives: TvboxLiveEntry[] = await buildLivesFromMembers(db, members, opts.liveTxtUrl);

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
