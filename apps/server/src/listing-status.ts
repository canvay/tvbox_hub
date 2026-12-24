import type { Context } from "hono";
import { inArray } from "drizzle-orm";
import { LISTING_STATUSES, type ListingStatus } from "@tvbox-hub/shared";
import type { AppDatabase } from "./db/index.js";
import { liveChannels, liveGroups, resourceSites, sites } from "./db/schema.js";

export const LISTING_BATCH_MAX = 100;

const TABLES = { resourceSites, sites, liveGroups, liveChannels } as const;
export type ListingEntity = keyof typeof TABLES;

/** 上架 / 下架取值校验：listed / unlisted */
export function parseListingStatus(value: unknown): ListingStatus | null {
  return typeof value === "string" && (LISTING_STATUSES as readonly string[]).includes(value)
    ? (value as ListingStatus)
    : null;
}

/** 批量请求体里的 ids：正整数数组、去重、单次上限 */
export function parseListingBatchIds(body: unknown): number[] | null {
  const raw = (body as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(raw) || raw.length > LISTING_BATCH_MAX) return null;
  const ids = raw.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return [...new Set(ids)];
}

/**
 * 批量设置上架 / 下架状态：只更新与目标状态不同的行并刷新 updatedAt。
 * updated 为实际变更条数，skipped 为已是目标状态的条数，missing 为不存在的 id 数。
 */
export async function setListingStatusBatch(
  db: AppDatabase["db"],
  entity: ListingEntity,
  ids: number[],
  status: ListingStatus,
): Promise<{ updated: number; skipped: number; missing: number }> {
  if (ids.length === 0) return { updated: 0, skipped: 0, missing: 0 };
  const table = TABLES[entity];
  const rows = await db
    .select({ id: table.id, listingStatus: table.listingStatus })
    .from(table)
    .where(inArray(table.id, ids));
  const toUpdate = rows.filter((r) => r.listingStatus !== status).map((r) => r.id);
  if (toUpdate.length > 0) {
    await db
      .update(table)
      .set({ listingStatus: status, updatedAt: new Date() })
      .where(inArray(table.id, toUpdate));
  }
  return {
    updated: toUpdate.length,
    skipped: rows.length - toUpdate.length,
    missing: ids.length - rows.length,
  };
}

/** 批量上架 / 下架路由的通用处理 */
export async function handleListingStatusBatch(
  c: Context,
  db: AppDatabase["db"],
  entity: ListingEntity,
) {
  const body = await c.req.json().catch(() => null);
  const status = parseListingStatus((body as { listingStatus?: unknown } | null)?.listingStatus);
  if (!status) return c.json({ error: "listingStatus 必须是 listed 或 unlisted" }, 400);
  const ids = parseListingBatchIds(body);
  if (!ids) {
    return c.json({ error: `ids 必须是正整数数组，单次最多 ${LISTING_BATCH_MAX} 条` }, 400);
  }
  return c.json(await setListingStatusBatch(db, entity, ids, status));
}
