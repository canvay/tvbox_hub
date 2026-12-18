import { useEffect, useRef, useState } from "react";
import type { Table } from "@tanstack/react-table";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type DataTableBulkActionsProps<TData> = {
  table: Table<TData>;
  /** 实体名称，例如「接口」「直播源」 */
  entityName: string;
  children: React.ReactNode;
};

/**
 * 勾选行后固定在底部中央的气泡操作条。0 选中时返回 null。
 * 包含选中数徽标、清除按钮、屏幕阅读器播报和方向键/Escape 键盘操作。
 */
export function DataTableBulkActions<TData>({
  table,
  entityName,
  children,
}: DataTableBulkActionsProps<TData>): React.ReactNode | null {
  const selectedCount = table.getFilteredSelectedRowModel().rows.length;
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    if (selectedCount === 0) return;
    const message = `已选中 ${selectedCount} ${entityName}，批量操作栏已显示。`;
    queueMicrotask(() => setAnnouncement(message));
    const timer = setTimeout(() => setAnnouncement(""), 3000);
    return () => clearTimeout(timer);
  }, [selectedCount, entityName]);

  function handleClearSelection() {
    table.resetRowSelection();
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    const buttons = toolbarRef.current?.querySelectorAll("button");
    if (!buttons || buttons.length === 0) return;

    const currentIndex = Array.from(buttons).findIndex(
      (button) => button === document.activeElement,
    );

    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        buttons[(currentIndex + 1) % buttons.length]?.focus();
        break;
      case "ArrowLeft":
        event.preventDefault();
        buttons[currentIndex <= 0 ? buttons.length - 1 : currentIndex - 1]?.focus();
        break;
      case "Home":
        event.preventDefault();
        buttons[0]?.focus();
        break;
      case "End":
        event.preventDefault();
        buttons[buttons.length - 1]?.focus();
        break;
      case "Escape": {
        // Radix 会在本处理器之前关闭下拉菜单，因此用 data-slot 判断 Escape 归属
        const target = event.target as HTMLElement;
        const activeElement = document.activeElement as HTMLElement;
        const isFromDropdown =
          target?.getAttribute("data-slot") === "dropdown-menu-trigger" ||
          activeElement?.getAttribute("data-slot") === "dropdown-menu-trigger" ||
          target?.closest('[data-slot="dropdown-menu-trigger"]') ||
          activeElement?.closest('[data-slot="dropdown-menu-trigger"]') ||
          target?.closest('[data-slot="dropdown-menu-content"]') ||
          activeElement?.closest('[data-slot="dropdown-menu-content"]');
        if (isFromDropdown) return;
        event.preventDefault();
        handleClearSelection();
        break;
      }
    }
  }

  if (selectedCount === 0) return null;

  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="sr-only" role="status">
        {announcement}
      </div>
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label={`批量操作：已选中 ${selectedCount} ${entityName}`}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={cn(
          "fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl",
          "transition-all delay-100 duration-300 ease-out hover:scale-105",
          "focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-x-2 rounded-xl border p-2 shadow-xl",
            "bg-background/95 backdrop-blur-lg supports-backdrop-filter:bg-background/60",
          )}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={handleClearSelection}
                className="size-6 rounded-full"
                aria-label="清除选择"
                title="清除选择 (Escape)"
              >
                <X className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>清除选择 (Escape)</TooltipContent>
          </Tooltip>

          <Separator orientation="vertical" className="h-5" aria-hidden="true" />

          <div className="flex items-center gap-1 text-sm">
            <Badge variant="default" className="min-w-8 rounded-lg">
              {selectedCount}
            </Badge>
            <span className="hidden sm:inline">{entityName}</span>
            <span>已选中</span>
          </div>

          <Separator orientation="vertical" className="h-5" aria-hidden="true" />

          {children}
        </div>
      </div>
    </>
  );
}
