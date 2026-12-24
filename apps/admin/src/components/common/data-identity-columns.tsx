import type { ColumnDef } from "@tanstack/react-table";
import type { DataSource, ListingStatus } from "@tvbox-hub/shared";
import { cn } from "@/lib/utils";
import { columnWidth } from "@/components/data-table/column-width";
import { arrayFilterFn } from "@/components/data-table/use-data-table";
import { formatSource } from "./data-identity-utils";
import { SourceCell, TimestampsCell } from "./data-identity";
import { ListingStatusBadge } from "./status-badge";
import { LISTING_STATUS_META } from "./status-badge-meta";

/** 数据身份的列表列：「来源」与「时间」两列，各对象的列表页共用。 */

/** 列表「来源」列 */
export function sourceColumn<T extends { source: DataSource | null }>(): ColumnDef<T> {
  return {
    id: "source",
    accessorFn: (row) => formatSource(row.source),
    header: "来源",
    cell: ({ row }) => <SourceCell source={row.original.source} />,
    enableSorting: false,
    meta: {
      label: "来源",
      className: columnWidth.medium,
      tdClassName: "truncate text-muted-foreground",
    },
  };
}

/** 列表「更新时间」列：只显示更新时间（短时间，悬停完整时间），按 #212 统一表头并置于最后一列 / 健康状态左侧 */
export function timestampsColumn<T extends { updatedAt: string }>(): ColumnDef<T> {
  return {
    id: "timestamps",
    accessorFn: (row) => row.updatedAt,
    header: "更新时间",
    cell: ({ row }) => <TimestampsCell updatedAt={row.original.updatedAt} />,
    enableSorting: false,
    meta: { label: "更新时间", className: columnWidth.compact },
  };
}

/** 列表「上架状态」列：站点 / 站点接口 / 频道 / 频道组共用，默认可见且与「健康状态」独立 */
export function listingStatusColumn<T extends { listingStatus: ListingStatus }>(): ColumnDef<T> {
  return {
    id: "listingStatus",
    accessorFn: (row) => LISTING_STATUS_META[row.listingStatus].label,
    header: "上架状态",
    cell: ({ row }) => <ListingStatusBadge status={row.original.listingStatus} />,
    filterFn: arrayFilterFn,
    enableSorting: false,
    meta: { label: "上架状态", className: columnWidth.short },
  };
}

/**
 * 「延迟」独立列（#212）：默认隐藏，在视图菜单开启后紧邻「健康状态」右侧。
 * 延迟读取函数由页面提供（不同实体的检测结果字段名不同）。
 */
export function latencyColumn<T>(readLatency: (row: T) => number | null | undefined): ColumnDef<T> {
  return {
    id: "latency",
    accessorFn: (row) => readLatency(row) ?? -1,
    header: "延迟",
    cell: ({ row }) => {
      const ms = readLatency(row.original);
      return (
        <span className={cn("tabular-nums", ms == null && "text-muted-foreground")}>
          {ms == null ? "-" : `${ms}ms`}
        </span>
      );
    },
    enableSorting: false,
    meta: { label: "延迟", className: columnWidth.count, tdClassName: "tabular-nums" },
  };
}
