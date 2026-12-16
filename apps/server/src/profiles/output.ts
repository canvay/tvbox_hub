import { asc, eq, inArray } from "drizzle-orm";
import { buildRepoConfig, type SiteType, type TvboxRepoConfig } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { parses, profiles, sites, spiderJars, wallpapers } from "../db/schema.js";
import { getProfileFlagValues, getProfileMembers } from "./membership.js";
import { buildTxtFromChannels } from "../routes/lives.js";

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
  const spiderUrl = profile?.spiderId
    ? (
        await db
          .select({ url: spiderJars.url })
          .from(spiderJars)
          .where(eq(spiderJars.id, profile.spiderId))
      )[0]?.url
    : undefined;

  const overrideById = new Map(
    (members.siteOverrides ?? []).map((o) => [o.siteId, o] as const),
  );

  return buildRepoConfig({
    sites: siteRows.map((r) => {
      const o = overrideById.get(r.id);
      let categories: string[] = [];
      try {
        const parsed: unknown = JSON.parse(r.categories);
        if (Array.isArray(parsed)) {
          categories = parsed.filter((v): v is string => typeof v === "string");
        }
      } catch {
        // 异常数据按无分类限制处理
      }
      return {
        id: r.id,
        name: r.name,
        type: r.type as SiteType,
        url: r.url,
        ext: r.ext,
        jar: r.jar,
        searchable: r.searchable as 0 | 1,
        quickSearch: r.quickSearch as 0 | 1,
        filterable: r.filterable as 0 | 1,
        hide: r.hide as 0 | 1,
        categories,
        style: r.style,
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
