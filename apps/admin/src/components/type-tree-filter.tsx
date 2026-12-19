import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  SITE_TYPES,
  SITE_TYPE_LABELS,
  SPIDER_TYPES,
  SPIDER_TYPE_SHORT_LABELS,
  type SpiderType,
} from "@tvbox-hub/shared";
import type { DataTableFacetConfig, FacetOption } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * 类型筛选：站点类型可多选，type=3 下可树形展开按爬虫类型细分。
 * selectedTypes 为空表示全部类型；type=3 选中且 selectedSpiderTypes 为空表示全部爬虫源。
 */
export function TypeTreeFilter({
  selectedTypes,
  selectedSpiderTypes,
  onChange,
}: {
  selectedTypes: number[];
  selectedSpiderTypes: SpiderType[];
  onChange: (types: number[], spiderTypes: SpiderType[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);

  const isAll = selectedTypes.length === 0 && selectedSpiderTypes.length === 0;
  const label = isAll
    ? "全部类型"
    : `已选 ${selectedTypes.length} 类${selectedSpiderTypes.length ? ` · ${selectedSpiderTypes.length} 爬虫` : ""}`;

  function toggleType(type: number, checked: boolean) {
    const types = checked
      ? [...new Set([...selectedTypes, type])].sort((a, b) => a - b)
      : selectedTypes.filter((t) => t !== type);
    onChange(types, type === 3 ? [] : selectedSpiderTypes);
  }

  function toggleSpider(spiderType: SpiderType, checked: boolean) {
    const spiderTypes = checked
      ? [...new Set([...selectedSpiderTypes, spiderType])]
      : selectedSpiderTypes.filter((s) => s !== spiderType);
    const types = spiderTypes.length
      ? [...new Set([...selectedTypes, 3])].sort((a, b) => a - b)
      : selectedTypes;
    onChange(types, spiderTypes);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="secondary" aria-label="类型筛选" className="w-44 justify-between">
          <span className="truncate">{label}</span>
          <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
          <div className="flex flex-col gap-0.5">
            {SITE_TYPES.map((type) => {
              const selected = selectedTypes.includes(type);
              const partial =
                type === 3 && selected && selectedSpiderTypes.length > 0;
              return (
                <div key={type}>
                  <div className="flex items-center gap-2 rounded-base px-1 py-1 hover:bg-muted">
                    <Checkbox
                      checked={partial ? "indeterminate" : selected}
                      onCheckedChange={(checked) => toggleType(type, checked === true)}
                      aria-label={`全选类型：${type} · ${SITE_TYPE_LABELS[type]}`}
                    />
                    {type === 3 ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={expanded ? "收起爬虫类型" : "展开爬虫类型"}
                        className="size-4 p-0 text-muted-foreground"
                        onClick={() => setExpanded((v) => !v)}
                      >
                        {expanded ? <ChevronDown /> : <ChevronRight />}
                      </Button>
                    ) : (
                      <span className="w-4" />
                    )}
                    <span className="text-sm">
                      {type} · {SITE_TYPE_LABELS[type]}
                    </span>
                  </div>
                  {type === 3 && expanded && (
                    <div className="ml-6 flex flex-col gap-0.5 border-l border-border pl-2">
                      {SPIDER_TYPES.map((spiderType) => (
                        <label
                          key={spiderType}
                          className="flex cursor-pointer items-center gap-2 rounded-base px-1 py-1 hover:bg-muted"
                        >
                          <Checkbox
                            checked={selectedSpiderTypes.includes(spiderType)}
                            onCheckedChange={(checked) => toggleSpider(spiderType, checked === true)}
                            aria-label={`选择 ${SPIDER_TYPE_SHORT_LABELS[spiderType]}`}
                          />
                          <span className="text-sm">
                            {SPIDER_TYPE_SHORT_LABELS[spiderType]}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-1 border-t border-border pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => onChange([], [])}
            >
              清除筛选
            </Button>
          </div>
      </PopoverContent>
    </Popover>
  );
}

const TYPE_PREFIX = "t:";
const SPIDER_PREFIX = "s:";

/** 虚线框按钮下拉内的树形内容：站点类型 + type=3 下按爬虫类型细分 */
function SiteTypeTreeContent({
  selected,
  applyValues,
}: {
  selected: Set<string>;
  applyValues: (next: string[]) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const selectedTypes = SITE_TYPES.filter((t) => selected.has(`${TYPE_PREFIX}${t}`));
  const selectedSpiderTypes = SPIDER_TYPES.filter((s) =>
    selected.has(`${SPIDER_PREFIX}${s}`),
  ) as SpiderType[];

  function toggleType(type: number, checked: boolean) {
    const next = new Set(selected);
    const key = `${TYPE_PREFIX}${type}`;
    if (checked) next.add(key);
    else next.delete(key);
    // type=3 的父级切换会清空爬虫子项（全选 vs 细分互斥）
    if (type === 3) for (const s of SPIDER_TYPES) next.delete(`${SPIDER_PREFIX}${s}`);
    applyValues(Array.from(next));
  }

  function toggleSpider(spiderType: SpiderType, checked: boolean) {
    const next = new Set(selected);
    const key = `${SPIDER_PREFIX}${spiderType}`;
    if (checked) {
      next.add(key);
      next.add(`${TYPE_PREFIX}3`);
    } else {
      next.delete(key);
    }
    applyValues(Array.from(next));
  }

  return (
    <div className="flex flex-col gap-0.5">
      {SITE_TYPES.map((type) => {
        const isSelected = selectedTypes.includes(type);
        const partial = type === 3 && isSelected && selectedSpiderTypes.length > 0;
        return (
          <div key={type}>
            <div className="flex items-center gap-2 rounded-base px-1 py-1 hover:bg-muted">
              <Checkbox
                checked={partial ? "indeterminate" : isSelected}
                onCheckedChange={(checked) => toggleType(type, checked === true)}
                aria-label={`全选类型：${type} · ${SITE_TYPE_LABELS[type]}`}
              />
              {type === 3 ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={expanded ? "收起爬虫类型" : "展开爬虫类型"}
                  className="size-4 p-0 text-muted-foreground"
                  onClick={() => setExpanded((v) => !v)}
                >
                  {expanded ? <ChevronDown /> : <ChevronRight />}
                </Button>
              ) : (
                <span className="w-4" />
              )}
              <span className="text-sm">
                {type} · {SITE_TYPE_LABELS[type]}
              </span>
            </div>
            {type === 3 && expanded && (
              <div className="ml-6 flex flex-col gap-0.5 border-l border-border pl-2">
                {SPIDER_TYPES.map((spiderType) => (
                  <label
                    key={spiderType}
                    className="flex cursor-pointer items-center gap-2 rounded-base px-1 py-1 hover:bg-muted"
                  >
                    <Checkbox
                      checked={selectedSpiderTypes.includes(spiderType)}
                      onCheckedChange={(checked) => toggleSpider(spiderType, checked === true)}
                      aria-label={`选择 ${SPIDER_TYPE_SHORT_LABELS[spiderType]}`}
                    />
                    <span className="text-sm">{SPIDER_TYPE_SHORT_LABELS[spiderType]}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {selected.size > 0 && (
        <div className="mt-1 border-t border-border pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={() => applyValues([])}
          >
            清除筛选
          </Button>
        </div>
      )}
    </div>
  );
}

/** 站点类型 + 爬虫类型的分面筛选配置，供「影视站点」同款虚线框按钮使用 */
export function siteTypeFacetConfig({
  selectedTypes,
  selectedSpiderTypes,
  onChange,
}: {
  selectedTypes: number[];
  selectedSpiderTypes: SpiderType[];
  onChange: (types: number[], spiderTypes: SpiderType[]) => void;
}): DataTableFacetConfig {
  const options: FacetOption[] = [
    ...SITE_TYPES.map((t) => ({
      label: `${t} · ${SITE_TYPE_LABELS[t]}`,
      value: `${TYPE_PREFIX}${t}`,
    })),
    ...SPIDER_TYPES.map((s) => ({
      label: `爬虫 · ${SPIDER_TYPE_SHORT_LABELS[s]}`,
      value: `${SPIDER_PREFIX}${s}`,
    })),
  ];
  return {
    columnId: "type",
    title: "类型",
    options,
    value: [
      ...selectedTypes.map((t) => `${TYPE_PREFIX}${t}`),
      ...selectedSpiderTypes.map((s) => `${SPIDER_PREFIX}${s}`),
    ],
    onValueChange: (values) => {
      const types = values
        .filter((v) => v.startsWith(TYPE_PREFIX))
        .map((v) => Number(v.slice(TYPE_PREFIX.length)));
      const spiderTypes = values
        .filter((v) => v.startsWith(SPIDER_PREFIX))
        .map((v) => v.slice(SPIDER_PREFIX.length) as SpiderType);
      onChange(types, spiderTypes);
    },
    renderContent: ({ selected, applyValues }) => (
      <SiteTypeTreeContent selected={selected} applyValues={applyValues} />
    ),
  };
}
