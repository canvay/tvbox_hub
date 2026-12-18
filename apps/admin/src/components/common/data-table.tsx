import type { ReactNode } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { TablePagination, paginate, PAGE_SIZE_OPTIONS } from "@/components/table-pagination";
import { cn } from "@/lib/utils";

export interface DataTableColumn<T> {
  /** 列标识（仅作 React key） */
  key: string;
  /** 表头内容 */
  header: ReactNode;
  /** 单元格渲染 */
  cell: (row: T) => ReactNode;
  /** 表头额外类 */
  headClassName?: string;
  /** 单元格额外类 */
  cellClassName?: string;
}

/** 客户端分页配置；不传则不渲染分页条 */
export interface DataTablePagination {
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

/**
 * 统一表格封装：列定义 + 加载骨架 + 客户端分页（接现有 table-pagination）。
 * 空态由调用方通过 empty 属性提供（通常用 StateEmpty），以便带自定义引导操作。
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  empty,
  pagination,
  paginationClassName,
  className,
  tableClassName,
}: {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  loading?: boolean;
  empty?: ReactNode;
  pagination?: DataTablePagination;
  /** 分页条额外类名（解析预览等场景保留原边框样式） */
  paginationClassName?: string;
  className?: string;
  tableClassName?: string;
}) {
  const paged = pagination
    ? paginate(rows, pagination.page, pagination.pageSize)
    : { items: rows, page: 1, pageCount: 1 };

  if (loading) {
    return (
      <div className={cn("flex flex-col gap-2", className)} aria-busy="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  }

  if (rows.length === 0) {
    return <div className={className}>{empty}</div>;
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <Table className={tableClassName}>
        <TableHeader>
          <TableRow>
            {columns.map((col) => (
              <TableHead key={col.key} className={col.headClassName}>
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {paged.items.map((row) => (
            <TableRow key={rowKey(row)}>
              {columns.map((col) => (
                <TableCell key={col.key} className={col.cellClassName}>
                  {col.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pagination && (
        <TablePagination
          total={rows.length}
          page={paged.page}
          pageSize={pagination.pageSize}
          onPageChange={pagination.onPageChange}
          onPageSizeChange={pagination.onPageSizeChange}
          className={paginationClassName}
        />
      )}
    </div>
  );
}

export { PAGE_SIZE_OPTIONS };
