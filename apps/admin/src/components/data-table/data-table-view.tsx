import type { ReactNode } from "react";
import { flexRender, type Table } from "@tanstack/react-table";
import { cn } from "@/lib/utils";
import {
  Table as UiTable,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTablePagination } from "./pagination";

type DataTableViewProps<TData> = {
  table: Table<TData>;
  /** 工具栏节点，通常由 <DataTableToolbar /> 组装后传入 */
  toolbar?: ReactNode;
  loading?: boolean;
  empty?: ReactNode;
  className?: string;
  tableClassName?: string;
  /** 是否给表格容器加边框，默认开启；嵌套在已有边框内时传 false */
  bordered?: boolean;
  /** 是否显示底部分页栏；数据量小、全量展示的表格传 false */
  showPagination?: boolean;
  /** 气泡操作条、确认框等，渲染在分页之后 */
  children?: ReactNode;
};

/** 纯渲染层：工具栏 → 表头/表体 → 分页；表格状态由页面通过 useReactTable 提供 */
export function DataTableView<TData>({
  table,
  toolbar,
  loading = false,
  empty,
  className,
  tableClassName,
  bordered = true,
  showPagination = true,
  children,
}: DataTableViewProps<TData>) {
  const rows = table.getRowModel().rows;
  const colSpan = Math.max(1, table.getVisibleLeafColumns().length);

  return (
    <div
      data-slot="data-table-view"
      className={cn(
        "flex flex-1 flex-col gap-4 max-sm:has-[div[role='toolbar']]:mb-16",
        className,
      )}
    >
      {toolbar}
      <div className={cn("overflow-hidden", bordered && "rounded-md border")}>
        <UiTable className={tableClassName}>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={cn(header.column.columnDef.meta?.thClassName)}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }, (_, index) => (
                <TableRow key={index}>
                  <TableCell colSpan={colSpan}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : rows.length > 0 ? (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                  className="group/row"
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={cn(cell.column.columnDef.meta?.tdClassName)}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={colSpan} className="h-24 text-center">
                  {empty ?? "暂无数据"}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </UiTable>
      </div>
      {/* 分页条固定在页面底部，滚动表格时始终可见 */}
      {showPagination && (
        <div className="sticky bottom-0 z-10 mt-auto bg-background/95 px-1 py-2 backdrop-blur supports-backdrop-filter:bg-background/60">
          <DataTablePagination table={table} />
        </div>
      )}
      {children}
    </div>
  );
}
