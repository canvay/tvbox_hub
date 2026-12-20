import { inArray } from "drizzle-orm";
import { formatJarAddress } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { spiderJars } from "../db/schema.js";

/**
 * 按 Jar 包 id 批量加载回拼后的地址（url + ;md5; 后缀）。
 * Java 站点由 jarId 绑定取地址；未绑定者不在 map 中，输出时留空回退到方案 spider。
 */
export async function loadJarAddresses(
  db: AppDatabase["db"],
  ids: Array<number | null>,
): Promise<Map<number, string>> {
  const uniqueIds = [...new Set(ids.filter((id): id is number => id !== null))];
  if (uniqueIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: spiderJars.id,
      url: spiderJars.url,
      md5: spiderJars.md5,
      suffix: spiderJars.urlSuffix,
    })
    .from(spiderJars)
    .where(inArray(spiderJars.id, uniqueIds));
  return new Map(rows.map((r) => [r.id, formatJarAddress(r.url, r.md5, r.suffix)] as const));
}
