import { useState } from "react";
import type { WallpaperPoolItem } from "@tvbox-hub/shared";
import { Section } from "@/components/profile-editor/section";
import { WallpaperPreviewDialog } from "@/components/wallpaper-preview-dialog";
import { WallpaperTile } from "@/components/wallpaper-tile";
import { Button } from "@/components/ui/button";

/** 方案「外观与系统」编辑区：展示全部壁纸，点击「设为壁纸」单选设置 */
export function WallpaperEditor({
  wallpapers,
  wallpaperId,
  onWallpaperIdChange,
}: {
  wallpapers: WallpaperPoolItem[];
  wallpaperId: string;
  onWallpaperIdChange: (value: string) => void;
}) {
  const [previewing, setPreviewing] = useState<WallpaperPoolItem | null>(null);

  return (
    <>
      <Section title="壁纸">
        <p className="text-xs text-muted-foreground">
          点击卡片上的「设为壁纸」选用，点击缩略图可预览大图。
        </p>
        {wallpapers.length === 0 ? (
          <p className="text-xs text-subtle">还没有壁纸——请到「壁纸」页添加</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {wallpapers.map((item) => {
              const selected = wallpaperId === String(item.id);
              return (
                <WallpaperTile
                  key={item.id}
                  item={item}
                  selected={selected}
                  onPreview={() => setPreviewing(item)}
                  action={
                    selected ? (
                      <div
                        className="flex h-7 items-center justify-center rounded-md bg-primary/10 text-xs font-medium text-primary"
                        data-testid={`wallpaper-current-${item.id}`}
                      >
                        当前使用
                      </div>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="w-full"
                        data-testid={`wallpaper-select-${item.id}`}
                        onClick={() => onWallpaperIdChange(String(item.id))}
                      >
                        设为壁纸
                      </Button>
                    )
                  }
                />
              );
            })}
          </ul>
        )}
      </Section>

      <WallpaperPreviewDialog
        wallpaper={previewing}
        onOpenChange={(open) => !open && setPreviewing(null)}
      />
    </>
  );
}
