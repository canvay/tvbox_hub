import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

/** 可折叠区块：chevron 标题（含条目数/已选数）+ 折叠内容，统一走 Collapsible */
export function CollapsibleSection({
  title,
  count,
  selectedCount,
  hint,
  open,
  onOpenChange,
  children,
  className,
  bare = false,
  detail = false,
}: {
  title: ReactNode;
  count?: number;
  selectedCount?: number;
  hint?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  className?: string;
  /** 去掉自身边框与圆角，便于放进统一的 divide-y 容器里合并展示 */
  bare?: boolean;
  /** 分组标题样式：仅箭头触发折叠，与「外部直播源」详情页频道组一致 */
  detail?: boolean;
}) {
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className={cn("group/collapsible", !bare && "rounded-base border border-border", className)}
    >
      {detail ? (
        <div className="flex items-center gap-2 px-2 py-1.5">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              aria-label={`切换${typeof title === "string" ? title : "分组"}`}
              className="flex size-6 shrink-0 items-center justify-center rounded-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ChevronDown className="size-4 -rotate-90 text-muted-foreground transition-transform group-data-[state=open]/collapsible:rotate-0" />
            </button>
          </CollapsibleTrigger>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-muted-foreground">
            {title}
            {count !== undefined ? `（${count}）` : ""}
          </span>
          {hint !== undefined && <span className="shrink-0 text-xs text-subtle">{hint}</span>}
          {selectedCount !== undefined && (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              已选 {selectedCount}
            </span>
          )}
        </div>
      ) : (
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 rounded-base px-2 py-1.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ChevronDown className="size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform group-data-[state=open]/collapsible:rotate-0" />
            <span className="truncate text-sm font-semibold text-muted-foreground">
              {title}
              {count !== undefined ? `（${count}）` : ""}
            </span>
            {(hint !== undefined || selectedCount !== undefined) && (
              <span className="ml-auto flex shrink-0 items-center gap-2">
                {hint !== undefined && <span className="text-xs text-subtle">{hint}</span>}
                {selectedCount !== undefined && (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    已选 {selectedCount}
                  </span>
                )}
              </span>
            )}
          </button>
        </CollapsibleTrigger>
      )}
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
