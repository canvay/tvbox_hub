import * as React from "react";
import { Check, CirclePlus } from "lucide-react";
import type { Column } from "@tanstack/react-table";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";

export type FacetOption = {
  label: string;
  value: string;
  icon?: React.ComponentType<{ className?: string }>;
};

/** 自定义下拉内容（如树形结构），替代默认平铺选项列表 */
export type FacetRenderContent = (args: {
  selected: Set<string>;
  applyValues: (next: string[]) => void;
}) => React.ReactNode;

type DataTableFacetedFilterProps<TData, TValue> = {
  column?: Column<TData, TValue>;
  title?: string;
  options: FacetOption[];
  /** 选项计数；不传则不展示（服务端筛选时计数会失真） */
  counts?: Map<string, number>;
  /** 受控选中值；传入后不再读写 column 的 filterValue */
  selectedValues?: string[];
  /** 受控模式下的选中值变更回调 */
  onValuesChange?: (values: string[]) => void;
  /** 自定义下拉内容（树形等），传入后替代默认平铺选项 */
  renderContent?: FacetRenderContent;
};

/** 分面多选筛选器：Popover + Command，支持受控与非受控两种用法 */
export function DataTableFacetedFilter<TData, TValue>({
  column,
  title,
  options,
  counts,
  selectedValues,
  onValuesChange,
  renderContent,
}: DataTableFacetedFilterProps<TData, TValue>) {
  const columnValues = (column?.getFilterValue() as string[] | undefined) ?? [];
  const currentValues = selectedValues ?? columnValues;
  const selected = new Set(currentValues);

  function applyValues(next: string[]) {
    if (onValuesChange) {
      onValuesChange(next);
    } else {
      column?.setFilterValue(next.length ? next : undefined);
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-8 border-dashed"
          aria-label={`筛选：${title ?? ""}`}
        >
          <CirclePlus className="size-4" />
          {title}
          {selected.size > 0 && (
            <>
              <Separator orientation="vertical" className="mx-2 h-4" />
              <Badge variant="default" className="rounded-sm px-1 font-normal lg:hidden">
                {selected.size}
              </Badge>
              <div className="hidden gap-1 lg:flex">
                {selected.size > 2 ? (
                  <Badge variant="default" className="rounded-sm px-1 font-normal">
                    已选 {selected.size} 项
                  </Badge>
                ) : (
                  options
                    .filter((option) => selected.has(option.value))
                    .map((option) => (
                      <Badge
                        variant="default"
                        key={option.value}
                        className="rounded-sm px-1 font-normal"
                      >
                        {option.label}
                      </Badge>
                    ))
                )}
              </div>
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className={cn(renderContent ? "w-64 p-2" : "w-50 p-0")} align="start">
        {renderContent ? (
          renderContent({ selected, applyValues })
        ) : (
          <Command>
            <CommandInput placeholder={title} />
            <CommandList>
              <CommandEmpty>无匹配结果</CommandEmpty>
              <CommandGroup>
                {options.map((option) => {
                  const isSelected = selected.has(option.value);
                  return (
                    <CommandItem
                      key={option.value}
                      onSelect={() => {
                        const next = new Set(selected);
                        if (isSelected) next.delete(option.value);
                        else next.add(option.value);
                        applyValues(Array.from(next));
                      }}
                    >
                      <div
                        className={cn(
                          "flex size-4 items-center justify-center rounded-sm border border-primary",
                          isSelected
                            ? "bg-primary text-primary-foreground"
                            : "opacity-50 [&_svg]:invisible",
                        )}
                      >
                        <Check className="size-4 text-background" />
                      </div>
                      {option.icon && <option.icon className="size-4 text-muted-foreground" />}
                      <span>{option.label}</span>
                      {counts?.get(option.value) !== undefined && (
                        <span className="ms-auto flex h-4 w-4 items-center justify-center font-mono text-xs">
                          {counts.get(option.value)}
                        </span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
              {selected.size > 0 && (
                <>
                  <CommandSeparator />
                  <CommandGroup>
                    <CommandItem
                      onSelect={() => applyValues([])}
                      className="justify-center text-center"
                    >
                      清除筛选
                    </CommandItem>
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}
