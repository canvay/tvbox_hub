import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  SITE_TYPES,
  SITE_TYPE_LABELS,
  SPIDER_TYPES,
  SPIDER_TYPE_SHORT_LABELS,
  type SpiderType,
} from "@tvbox-hub/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);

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
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        variant="secondary"
        aria-label="类型筛选"
        aria-expanded={open}
        className="w-44 justify-between"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} />
      </Button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-64 rounded-base border border-border bg-surface p-2 shadow-lg">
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
                      <button
                        type="button"
                        aria-label={expanded ? "收起爬虫类型" : "展开爬虫类型"}
                        className="cursor-pointer text-muted-foreground"
                        onClick={() => setExpanded((v) => !v)}
                      >
                        {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      </button>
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
        </div>
      )}
    </div>
  );
}
