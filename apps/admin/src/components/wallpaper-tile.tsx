import { useState, type ReactNode } from "react";
import { ImageOff, Pencil, Trash2 } from "lucide-react";
import type { WallpaperPoolItem } from "@tvbox-hub/shared";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** 壁纸平铺卡片：点击缩略图预览大图，底部展示名称与编辑/删除操作；可选选中态、角标操作与自定义操作 */
export function WallpaperTile({
  item,
  onPreview,
  onEdit,
  onDelete,
  selected = false,
  testId,
  cornerAction,
  action,
}: {
  item: Pick<WallpaperPoolItem, "id" | "name" | "url">;
  onPreview: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  selected?: boolean;
  testId?: string;
  /** 渲染在缩略图右上角的角标操作（如选择复选框） */
  cornerAction?: ReactNode;
  action?: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <li
      data-testid={testId}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-base border border-border bg-card",
        selected && "border-primary ring-1 ring-primary",
      )}
    >
      {cornerAction && <div className="absolute end-2 top-2 z-10">{cornerAction}</div>}
      <button
        type="button"
        className="relative aspect-video w-full cursor-pointer overflow-hidden bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        aria-label={`预览壁纸 ${item.name}`}
        title="点击预览大图"
        onClick={onPreview}
      >
        {failed ? (
          <span className="flex size-full flex-col items-center justify-center gap-1 text-subtle">
            <ImageOff className="size-6" aria-hidden="true" />
            <span className="text-xs">图片加载失败</span>
          </span>
        ) : (
          <img
            src={item.url}
            alt={item.name}
            loading="lazy"
            className="size-full object-cover"
            onError={() => setFailed(true)}
          />
        )}
      </button>
      <div className="flex items-center gap-1 border-t border-border px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium" title={item.name}>
            {item.name}
          </div>
          <div className="truncate font-mono text-xs text-subtle" title={item.url}>
            {item.url}
          </div>
        </div>
        {onEdit && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`编辑 壁纸 ${item.name}`}
            title="编辑"
            onClick={onEdit}
          >
            <Pencil />
          </Button>
        )}
        {onDelete && (
          <Button
            variant="link-danger"
            size="icon"
            aria-label={`删除 壁纸 ${item.name}`}
            title="删除"
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      {action && <div className="border-t border-border px-3 py-2">{action}</div>}
    </li>
  );
}
