import type { ColumnDef } from "@tanstack/react-table";
import type { DataSource } from "@tvbox-hub/shared";
import { columnWidth } from "@/components/data-table/column-width";
import { formatSource } from "./data-identity-utils";
import { SourceCell, TimestampsCell } from "./data-identity";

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

/** 列表「时间」列：添加时间在上、更新时间在下 */
export function timestampsColumn<
  T extends { createdAt: string; updatedAt: string },
>(): ColumnDef<T> {
  return {
    id: "timestamps",
    accessorFn: (row) => row.updatedAt,
    header: "时间",
    cell: ({ row }) => (
      <TimestampsCell createdAt={row.original.createdAt} updatedAt={row.original.updatedAt} />
    ),
    enableSorting: false,
    meta: { label: "时间", className: columnWidth.compact },
  };
}
