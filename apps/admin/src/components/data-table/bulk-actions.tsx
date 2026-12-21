import { useEffect, useRef, useState } from "react";
import type { Table } from "@tanstack/react-table";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type BulkActionsBarProps = {
  selectedCount: number;
  /** 实体名称，例如「接口」「直播源」 */
  entityName: string;
  onClearSelection: () => void;
  /** 定位方式：页面级 fixed（默认），或抽屉等定位容器内的 absolute */
  position?: "fixed" | "absolute";
  children: React.ReactNode;
};

/**
 * 勾选后固定在底部中央的气泡操作条。0 选中时返回 null。
 * 包含选中数徽标、清除按钮、屏幕阅读器播报和方向键/Escape 键盘操作。
 */
export function BulkActionsBar({
  selectedCount,
  entityName,
  onClearSelection,
  position = "fixed",
  children,
}: BulkActionsBarProps): React.ReactNode | null {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const [open, setOpen] = useState(selectedCount > 0);
  const [display, setDisplay] = useState({ count: selectedCount, entityName });

  useEffect(() => {
    if (selectedCount > 0) {
      setDisplay({ count: selectedCount, entityName });
      setOpen(true);
    }
  }, [selectedCount, entityName]);

  // 选中归零后保留最后一帧内容播放退场动画，动画结束再卸载
  useEffect(() => {
    if (selectedCount > 0 || display.count === 0) return;
    setOpen(false);
    const timer = setTimeout(() => setDisplay((prev) => ({ ...prev, count: 0 })), 200);
    return () => clearTimeout(timer);
  }, [selectedCount, display.count, entityName]);

  useEffect(() => {
    if (selectedCount === 0) return;
    const message = `已选中 ${selectedCount} ${entityName}，批量操作栏已显示。`;
    queueMicrotask(() => setAnnouncement(message));
    const timer = setTimeout(() => setAnnouncement(""), 3000);
    return () => clearTimeout(timer);
  }, [selectedCount, entityName]);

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
        onClearSelection();
        break;
      }
    }
  }

  if (display.count === 0) return null;

  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="sr-only" role="status">
        {announcement}
      </div>
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label={`批量操作：已选中 ${display.count} ${display.entityName}`}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        data-state={open ? "open" : "closed"}
        className={cn(
          position,
          "bottom-20 left-1/2 z-popover w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-xl",
          "transition-transform duration-200 ease-out hover:scale-105",
          "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:slide-in-from-bottom-2",
          "data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-closed:slide-out-to-bottom-2 data-closed:duration-150",
          "fill-mode-forwards",
          "focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-x-2 rounded-xl border p-2 whitespace-nowrap shadow-xl",
            "bg-background/95 backdrop-blur-lg supports-backdrop-filter:bg-background/60",
          )}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={onClearSelection}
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
              {display.count}
            </Badge>
            <span className="hidden sm:inline">{display.entityName}</span>
            <span>已选中</span>
          </div>

          <Separator orientation="vertical" className="h-5" aria-hidden="true" />

          {children}
        </div>
      </div>
    </>
  );
}

type DataTableBulkActionsProps<TData> = {
  table: Table<TData>;
  entityName: string;
  children: React.ReactNode;
};

/** 表格勾选后的底部批量操作条：从 TanStack Table 的选中行派生数量并清除选择 */
export function DataTableBulkActions<TData>({
  table,
  entityName,
  children,
}: DataTableBulkActionsProps<TData>): React.ReactNode | null {
  return (
    <BulkActionsBar
      selectedCount={table.getFilteredSelectedRowModel().rows.length}
      entityName={entityName}
      onClearSelection={() => table.resetRowSelection()}
    >
      {children}
    </BulkActionsBar>
  );
}
