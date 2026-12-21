import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { StateEmpty } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** 站点标签选项（name + 引用数） */
export interface TagOption {
  name: string;
  count: number;
}

/** 标签多选筛选：命中任一已选标签；选项来自 /api/sites/tags */
export function TagMultiFilter({
  selected,
  options,
  onChange,
}: {
  selected: string[];
  options: TagOption[];
  onChange: (tags: string[]) => void;
}) {
  const [open, setOpen] = useState(false);

  const allTags = useMemo(() => {
    const names = new Set(options.map((o) => o.name));
    selected.forEach((tag) => names.add(tag));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [options, selected]);

  const label = selected.length ? `已选 ${selected.length} 个标签` : "全部标签";

  function toggle(tag: string, checked: boolean) {
    onChange(checked ? [...new Set([...selected, tag])] : selected.filter((t) => t !== tag));
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          aria-label="标签筛选"
          className="w-40 justify-between"
        >
          <span className="truncate">{label}</span>
          <ChevronDown
            className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2">
        {allTags.length === 0 ? (
          <StateEmpty compact title="暂无标签" />
        ) : (
          <div className="flex flex-col gap-0.5">
            {allTags.map((tag) => (
              <label
                key={tag}
                className="flex cursor-pointer items-center gap-2 rounded-base px-1 py-1 hover:bg-muted"
              >
                <Checkbox
                  checked={selected.includes(tag)}
                  onCheckedChange={(checked) => toggle(tag, checked === true)}
                  aria-label={`选择标签 ${tag}`}
                />
                <span className="min-w-0 flex-1 truncate text-sm">{tag}</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {options.find((o) => o.name === tag)?.count ?? 0}
                </span>
              </label>
            ))}
          </div>
        )}
        <div className="mt-1 border-t border-border pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={() => onChange([])}
          >
            清除标签筛选
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
