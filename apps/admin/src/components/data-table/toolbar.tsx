import type { ReactNode } from "react";
import { X } from "lucide-react";
import type { Table } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DataTableFacetedFilter,
  type FacetOption,
  type FacetRenderContent,
} from "./faceted-filter";
import { DataTableViewOptions } from "./view-options";

export type DataTableFacetConfig = {
  columnId: string;
  title: string;
  options: FacetOption[];
  /** 可选计数（如 column.getFacetedUniqueValues()）；不传则不展示 */
  counts?: Map<string, number>;
  /** 受控选中值（不传则读写 column 的 filterValue） */
  value?: string[];
  onValueChange?: (values: string[]) => void;
  /** 自定义下拉内容（如树形结构），传入后替代默认平铺选项 */
  renderContent?: FacetRenderContent;
};

type DataTableToolbarProps<TData> = {
  table: Table<TData>;
  searchPlaceholder?: string;
  /** 搜索对应的列 id；不传则使用 globalFilter */
  searchKey?: string;
  /** 搜索同时匹配的列 id（名称/地址等）；此时读写 globalFilter，配合 searchFieldsFilterFn 使用 */
  searchFields?: string[];
  /** 受控搜索值（由页面保存，用于驱动服务端查询） */
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  filters?: DataTableFacetConfig[];
  /** 额外控件（如 TypeTreeFilter），渲染在筛选按钮之后 */
  toolbarExtra?: ReactNode;
};

/** 表格工具栏：搜索、分面筛选、重置、视图选项 */
export function DataTableToolbar<TData>({
  table,
  searchPlaceholder = "搜索...",
  searchKey,
  searchFields,
  searchValue,
  onSearchChange,
  filters = [],
  toolbarExtra,
}: DataTableToolbarProps<TData>) {
  const columnFilterValue = searchKey
    ? ((table.getColumn(searchKey)?.getFilterValue() as string | undefined) ?? "")
    : (table.getState().globalFilter ?? "");
  const value =
    searchValue !== undefined
      ? searchValue
      : searchFields
        ? ((table.getState().globalFilter as string | undefined) ?? "")
        : columnFilterValue;

  const isFiltered =
    Boolean(value) ||
    filters.some((filter) => (filter.value?.length ?? 0) > 0) ||
    table.getState().columnFilters.length > 0 ||
    Boolean(table.getState().globalFilter);

  function handleSearchChange(next: string) {
    if (onSearchChange) {
      onSearchChange(next);
    } else if (searchKey && !searchFields) {
      table.getColumn(searchKey)?.setFilterValue(next);
    } else {
      table.setGlobalFilter(next);
    }
  }

  function handleReset() {
    onSearchChange?.("");
    filters.forEach((filter) => filter.onValueChange?.([]));
    table.resetColumnFilters();
    table.setGlobalFilter("");
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-1 flex-col-reverse items-start gap-2 sm:flex-row sm:items-center">
        <Input
          placeholder={searchPlaceholder}
          value={value}
          onChange={(event) => handleSearchChange(event.target.value)}
          className="h-8 w-full sm:w-56 lg:w-64"
        />
        <div className="flex flex-wrap gap-2">
          {filters.map((filter) => (
            <DataTableFacetedFilter
              key={filter.columnId}
              column={table.getColumn(filter.columnId)}
              title={filter.title}
              options={filter.options}
              counts={filter.counts}
              selectedValues={filter.value}
              onValuesChange={filter.onValueChange}
              renderContent={filter.renderContent}
            />
          ))}
          {toolbarExtra}
        </div>
        {isFiltered && (
          <Button variant="ghost" size="sm" onClick={handleReset} className="h-8 px-2 lg:px-3">
            重置
            <X className="ms-2 size-4" />
          </Button>
        )}
      </div>
      <DataTableViewOptions table={table} />
    </div>
  );
}
