import { asc } from "drizzle-orm";
import { normalizeLiveLines, type ParseConfigResult } from "@tvbox-hub/shared";
import type { AppDatabase } from "./db/index.js";
import {
  externalLiveSources,
  liveChannels,
  liveGroups,
  parses,
  sites,
  spiderJars,
} from "./db/schema.js";

/**
 * 库内全部线路地址 → 所在频道（精确字符串，不做归一化）。
 * 按 id 升序保证同一地址命中时定位稳定。
 */
export async function existingLineUrlIndex(
  db: AppDatabase["db"],
): Promise<Map<string, { channelId: number; channelName: string }>> {
  const rows = await db
    .select({ id: liveChannels.id, name: liveChannels.name, urls: liveChannels.urls })
    .from(liveChannels)
    .orderBy(asc(liveChannels.id));
  const index = new Map<string, { channelId: number; channelName: string }>();
  for (const row of rows) {
    for (const line of normalizeLiveLines(JSON.parse(row.urls))) {
      if (!index.has(line.url)) {
        index.set(line.url, { channelId: row.id, channelName: row.name });
      }
    }
  }
  return index;
}

/**
 * 为解析预览附上库内命中标记：
 * - 接口地址 / 站点地址 / 线路地址命中 → 预览显示「已存在 · 将跳过」
 * - 同名分组归并、解析器 / Jar 覆盖更新 → 保留各自的既有标记与文案，不与跳过混淆
 */
export async function annotateParsedWithExisting(db: AppDatabase["db"], parsed: ParseConfigResult) {
  const [siteRows, liveRows, lineOwners, groupRows, parseRows, jarRows] = await Promise.all([
    db.select({ url: sites.url }).from(sites),
    db.select({ url: externalLiveSources.url }).from(externalLiveSources),
    existingLineUrlIndex(db),
    db.select({ name: liveGroups.name, password: liveGroups.password }).from(liveGroups),
    db.select({ url: parses.url }).from(parses),
    db.select({ url: spiderJars.url }).from(spiderJars),
  ]);
  const siteUrls = new Set(siteRows.map((r) => r.url));
  const liveUrls = new Set(liveRows.map((r) => r.url));
  const groupKeys = new Set(groupRows.map((r) => `${r.name}\0${r.password ?? ""}`));
  const parseUrls = new Set(parseRows.map((r) => r.url));
  const jarUrls = new Set(jarRows.map((r) => r.url));

  return {
    ...parsed,
    sites: parsed.sites.map((s) => ({ ...s, existing: siteUrls.has(s.api) })),
    lives: parsed.lives.map((l) => ({ ...l, sourceExists: liveUrls.has(l.url) })),
    builtinLiveGroups: parsed.builtinLiveGroups.map((g) => {
      const duplicateLines = g.channels.flatMap((ch) =>
        ch.urls.filter((u) => lineOwners.has(u.url)).map((u) => u.url),
      );
      return {
        ...g,
        groupExists: groupKeys.has(`${g.name}\0${g.password ?? ""}`),
        duplicateLineCount: duplicateLines.length,
        duplicateLines,
      };
    }),
    parses: parsed.parses.map((p) => ({ ...p, existing: parseUrls.has(p.url) })),
    spiders: parsed.spiders.map((s) => ({ ...s, existing: jarUrls.has(s.url) })),
  };
}
