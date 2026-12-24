import type { ColumnDef } from "@tanstack/react-table";
import type { DataSource, ListingStatus } from "@tvbox-hub/shared";
import { columnWidth } from "@/components/data-table/column-width";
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

/** 列表「时间」列：只显示更新时间（短时间，悬停完整时间） */
export function timestampsColumn<T extends { updatedAt: string }>(): ColumnDef<T> {
  return {
    id: "timestamps",
    accessorFn: (row) => row.updatedAt,
    header: "时间",
    cell: ({ row }) => <TimestampsCell updatedAt={row.original.updatedAt} />,
    enableSorting: false,
    meta: { label: "时间", className: columnWidth.compact },
  };
}

/** 列表「上架状态」列：站点 / 站点接口 / 频道 / 频道组共用，默认可见 */
export function listingStatusColumn<T extends { listingStatus: ListingStatus }>(): ColumnDef<T> {
  return {
    id: "listingStatus",
    accessorFn: (row) => LISTING_STATUS_META[row.listingStatus].label,
    header: "上架状态",
    cell: ({ row }) => <ListingStatusBadge status={row.original.listingStatus} />,
    filterFn: (row, id, value: unknown) =>
      !Array.isArray(value) || value.length === 0 || value.includes(row.getValue(id)),
    enableSorting: false,
    meta: { label: "上架状态", className: columnWidth.short },
  };
}
