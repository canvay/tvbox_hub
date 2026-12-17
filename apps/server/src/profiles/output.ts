import { asc, eq, inArray } from "drizzle-orm";
import { buildRepoConfig, type SiteType, type TvboxRepoConfig } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { parses, profiles, resourceSites, sites, wallpapers } from "../db/schema.js";
import { getProfileFlagValues, getProfileMembers } from "./membership.js";
import { buildTxtFromChannels } from "../routes/lives.js";
import { loadJarAddresses } from "./jar-address.js";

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

  const liveTxt = await buildTxtFromChannels(db, members.channelIds);
  const lives = liveTxt.trim()
    ? [{ name: "直播", type: 0, url: opts.liveTxtUrl }]
    : [];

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
