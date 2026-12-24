import type { HTMLAttributes, ReactNode } from "react";
import type { Row, Table } from "@tanstack/react-table";
import { cn } from "@/lib/utils";
import {
  Table as UiTable,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StateEmpty, StateLoading } from "@/components/common/states";
import { isStickySelectColumn, stickyColumnClass } from "./column-width";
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
  /** 给每个数据行附加属性（拖拽排序、data-testid 等） */
  getRowProps?: (row: Row<TData>) => HTMLAttributes<HTMLTableRowElement>;
};

/**
 * 渲染列模板（表头/单元格可能是字符串、ReactNode 或渲染函数）。
 * 直接调用渲染函数而不是交给 React 当组件类型：页面通常每次渲染都重建 columns，
 * 内联函数身份变化会让 React 卸载重挂整个单元格子树（例如图标重新加载导致闪烁）。
 */
function renderTemplate<P extends object>(template: unknown, props: P): ReactNode {
  if (typeof template === "function") return (template as (props: P) => ReactNode)(props);
  if (typeof template === "string") return template;
  return (template as ReactNode) ?? null;
}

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
  getRowProps,
}: DataTableViewProps<TData>) {
  const rows = table.getRowModel().rows;
  const leafColumns = table.getVisibleLeafColumns();
  const colSpan = Math.max(1, leafColumns.length);
  const hasSelect = leafColumns.some((column) =>
    isStickySelectColumn(column.columnDef.meta?.className, column.columnDef.meta?.stickyClassName),
  );

  return (
    <div
      data-slot="data-table-view"
      className={cn("flex flex-1 flex-col gap-4 max-sm:has-[div[role='toolbar']]:mb-16", className)}
    >
      {toolbar}
      {/* 横向溢出时允许滚动而不截断右侧列（如影视接口开启「所属站点」后） */}
      <div className={cn("overflow-x-auto overflow-y-hidden", bordered && "rounded-md border")}>
        <UiTable className={cn("table-auto", tableClassName)}>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="group/row">
                {headerGroup.headers.map((header) => {
                  const meta = header.column.columnDef.meta;
                  return (
                    <TableHead
                      key={header.id}
                      className={cn(
                        "bg-background group-hover/row:bg-muted group-data-[state=selected]/row:bg-muted",
                        meta?.className,
                        meta?.thClassName,
                        stickyColumnClass(meta?.className, meta?.stickyClassName, hasSelect),
                      )}
                    >
                      {header.isPlaceholder
                        ? null
                        : renderTemplate(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={colSpan} className="p-4">
                  <StateLoading rows={4} />
                </TableCell>
              </TableRow>
            ) : rows.length > 0 ? (
              rows.map((row) => {
                const rowProps = getRowProps?.(row);
                return (
                  <TableRow
                    key={row.id}
                    {...rowProps}
                    data-state={row.getIsSelected() && "selected"}
                    className={cn("group/row", rowProps?.className)}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const meta = cell.column.columnDef.meta;
                      const sticky = stickyColumnClass(
                        meta?.className,
                        meta?.stickyClassName,
                        hasSelect,
                      );
                      return (
                        <TableCell
                          key={cell.id}
                          className={cn(
                            "bg-background group-hover/row:bg-muted group-data-[state=selected]/row:bg-muted",
                            meta?.className,
                            meta?.tdClassName,
                            row.depth > 0 && (sticky ? "bg-muted" : "bg-muted/30"),
                            sticky,
                          )}
                        >
                          {renderTemplate(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={colSpan} className="h-24 text-center">
                  {empty ?? <StateEmpty />}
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
