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
}: {
  title: ReactNode;
  count?: number;
  selectedCount?: number;
  hint?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className={cn("group/collapsible rounded-base border border-border", className)}
    >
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
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
