import { useCallback, useRef } from "react";
import { LISTING_STATUSES, type ListingStatus } from "@tvbox-hub/shared";
import { CircleCheck, CircleMinus } from "lucide-react";
import { notify } from "./notify";
import { LISTING_STATUS_META } from "./status-badge-meta";

/** 上架状态筛选（服务端筛选：all 表示不限制） */
export type ListingStatusFilter = ListingStatus | "all";

export const LISTING_STATUS_FILTER_OPTIONS = LISTING_STATUSES.map((value) => ({
  label: LISTING_STATUS_META[value].label,
  value,
}));

export function listingStatusQuery(filter: ListingStatusFilter): string {
  return filter === "all" ? "" : filter;
}

/** 分面控件为多选形态，上架状态只取单选：新勾选项优先，取消勾选回到全部 */
export function nextListingStatusFilter(
  current: ListingStatusFilter,
  values: string[],
): ListingStatusFilter {
  const next = values.find((value) => value !== current) ?? values[0];
  return (next as ListingStatusFilter | undefined) ?? "all";
}

/**
 * 始终调用最新一次渲染的回调：toast 的「撤销」可能在筛选条件变化后才触发，
 * 若捕获旧闭包会用过期的筛选条件重新拉列表。
 */
export function useLatestCallback<T extends (...args: never[]) => unknown>(fn: T): T {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: Parameters<T>) => ref.current(...args), []) as T;
}

/** 单条行操作：按当前状态生成「上架」或「下架」切换操作 */
export function listingStatusRowAction(
  status: ListingStatus,
  onToggle: (next: ListingStatus) => void,
) {
  const next: ListingStatus = status === "listed" ? "unlisted" : "listed";
  return {
    label: next === "listed" ? "上架" : "下架",
    icon: next === "listed" ? CircleCheck : CircleMinus,
    onSelect: () => onToggle(next),
  };
}

interface ListingBatchResult {
  updated: number;
  skipped: number;
  missing: number;
}

/**
 * 调用四类实体共用的批量上架 / 下架接口并统一反馈。
 * 下架明确「不影响已配置输出」，并提供一次「撤销」。
 */
export async function applyListingStatus({
  endpoint,
  ids,
  status,
  entityName,
  onDone,
  onUndo,
}: {
  endpoint: string;
  ids: number[];
  status: ListingStatus;
  entityName: string;
  onDone: () => Promise<void> | void;
  onUndo?: () => Promise<void> | void;
}): Promise<boolean> {
  if (ids.length === 0) return false;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, listingStatus: status }),
    });
    const body = (await res.json().catch(() => ({}))) as ListingBatchResult & { error?: string };
    if (!res.ok) {
      notify.error(body.error ?? "状态更新失败");
      return false;
    }
    const actionText = status === "listed" ? "上架" : "下架";
    const details = [
      body.skipped ? `跳过 ${body.skipped} 个已是${actionText}` : "",
      body.missing ? `失败 ${body.missing} 个（不存在）` : "",
    ].filter(Boolean);
    const message =
      status === "listed"
        ? `已上架 ${body.updated} 个${entityName}`
        : `已下架 ${body.updated} 个${entityName}。不能再被添加到方案；已在方案中的成员仍会输出，如需移除请在方案中删除`;
    notify.success([message, ...details].join("，"), {
      action:
        status === "unlisted" && body.updated > 0 && onUndo
          ? { label: "撤销", onClick: () => void onUndo?.() }
          : undefined,
    });
    await onDone();
    return true;
  } catch (err) {
    notify.error(err instanceof Error ? err.message : "状态更新失败");
    return false;
  }
}
