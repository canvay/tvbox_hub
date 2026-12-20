import { useEffect, useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getExpandedRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  type ColumnDef,
  type ExpandedState,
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
  /** 返回子行以启用树形表格；子行与父行共用同一套列定义 */
  getSubRows?: (row: TData, index: number) => TData[] | undefined;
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
  getSubRows,
  initialPageSize = 20,
  enableRowSelection = true,
}: UseDataTableOptions<TData>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: initialPageSize,
  });

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility, rowSelection, expanded, pagination },
    getRowId,
    getSubRows,
    enableRowSelection,
    // 页面常在 render 中重建 data 数组；保持默认开启会让每次渲染都重置页码/展开态
    autoResetPageIndex: false,
    autoResetExpanded: false,
    // 子行始终跟随父行展示，不单独计入分页
    paginateExpandedRows: false,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onExpandedChange: setExpanded,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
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
  }, [pageCount, pagination.pageIndex, table]);

  return { table, sorting, columnVisibility, rowSelection, pagination };
}
