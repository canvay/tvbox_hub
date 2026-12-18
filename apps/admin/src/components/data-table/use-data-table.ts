import { useEffect, useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  type ColumnDef,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";

type UseDataTableOptions<TData> = {
  data: TData[];
  columns: ColumnDef<TData>[];
  /** 建议始终传入稳定 id，避免异步刷新后勾选错位 */
  getRowId?: (row: TData, index: number) => string;
  initialPageSize?: number;
  enableRowSelection?: boolean;
};

/**
 * 统一封装 useReactTable 的 row models 与本地状态（排序、列显隐、勾选、分页）。
 * 页面拿到 table 实例后可自行组合工具栏、视图与气泡操作条。
 */
export function useDataTable<TData>({
  data,
  columns,
  getRowId,
  initialPageSize = 20,
  enableRowSelection = true,
}: UseDataTableOptions<TData>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: initialPageSize,
  });

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility, rowSelection, pagination },
    getRowId,
    enableRowSelection,
    // 页面常在 render 中重建 data 数组；保持默认开启会让每次渲染都重置页码，造成死循环
    autoResetPageIndex: false,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  });

  // 数据变少（筛选/删除）时修正越界页码，替代 autoResetPageIndex
  const pageCount = table.getPageCount();
  useEffect(() => {
    if (pageCount > 0 && pagination.pageIndex >= pageCount) {
      table.setPageIndex(pageCount - 1);
    }
  }, [pageCount, pagination.pageIndex]);

  return { table, sorting, columnVisibility, rowSelection, pagination };
}
