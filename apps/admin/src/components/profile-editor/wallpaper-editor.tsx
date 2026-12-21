import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import type { WallpaperPoolItem } from "@tvbox-hub/shared";
import { StateEmpty } from "@/components/common/states";
import { Section } from "@/components/profile-editor/section";
import { WallpaperPreviewDialog } from "@/components/wallpaper-preview-dialog";
import { WallpaperTile } from "@/components/wallpaper-tile";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/** 方案「外观与系统」编辑区：展示当前选用的壁纸，通过右侧抽屉从壁纸库搜索选择替换 */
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");

  const currentWallpaper = useMemo(
    () => wallpapers.find((item) => String(item.id) === wallpaperId) ?? null,
    [wallpapers, wallpaperId],
  );

  const searchQuery = query.trim().toLowerCase();
  const filteredWallpapers = useMemo(
    () =>
      wallpapers.filter(
        (item) =>
          !searchQuery ||
          item.name.toLowerCase().includes(searchQuery) ||
          item.url.toLowerCase().includes(searchQuery),
      ),
    [wallpapers, searchQuery],
  );

  return (
    <>
      <Section
        title="壁纸"
        action={
          <Button
            variant="secondary"
            size="sm"
            data-testid="open-wallpaper-picker"
            onClick={() => {
              setQuery("");
              setPickerOpen(true);
            }}
          >
            选择壁纸
          </Button>
        }
      >
        <p className="text-xs text-muted-foreground">
          点击「选择壁纸」从壁纸库中搜索并替换，点击缩略图可预览大图。
        </p>
        {wallpaperId === "none" ? (
          <p className="text-xs text-subtle">未选择壁纸</p>
        ) : currentWallpaper ? (
          <ul className="grid max-w-sm gap-4">
            <WallpaperTile
              item={currentWallpaper}
              testId={`wallpaper-current-${currentWallpaper.id}`}
              onPreview={() => setPreviewing(currentWallpaper)}
              cornerAction={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="rounded-sm bg-background/70 text-danger transition-colors hover:bg-background/90 hover:text-danger"
                  aria-label={`取消选择壁纸 ${currentWallpaper.name}`}
                  title="取消选择"
                  data-testid={`wallpaper-clear-${currentWallpaper.id}`}
                  onClick={() => onWallpaperIdChange("none")}
                >
                  <Trash2 className="size-4" />
                </Button>
              }
            />
          </ul>
        ) : (
          <p className="text-xs text-subtle">（壁纸已失效）</p>
        )}
      </Section>

      <Sheet open={pickerOpen} onOpenChange={setPickerOpen}>
        <SheetContent
          side="right"
          data-testid="wallpaper-picker-drawer"
          className="flex w-full flex-col gap-0 sm:max-w-xl"
        >
          <SheetHeader className="border-b border-border">
            <SheetTitle>选择壁纸</SheetTitle>
            <SheetDescription>从壁纸库中搜索并选择要选用的壁纸。</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
            <Input
              aria-label="搜索壁纸"
              placeholder="按壁纸名称或地址搜索…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="min-h-0 flex-1 overflow-y-auto">
              {wallpapers.length === 0 ? (
                <StateEmpty compact description="还没有壁纸——请到「壁纸」页添加" />
              ) : filteredWallpapers.length === 0 ? (
                <StateEmpty compact description="没有匹配的壁纸" />
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2">
                  {filteredWallpapers.map((item) => {
                    const selected = wallpaperId === String(item.id);
                    return (
                      <WallpaperTile
                        key={item.id}
                        item={item}
                        selected={selected}
                        onPreview={() => setPreviewing(item)}
                        cornerAction={
                          <Checkbox
                            data-testid={`wallpaper-select-${item.id}`}
                            className="rounded-sm bg-background/70 transition-colors hover:bg-background/90"
                            checked={selected}
                            onCheckedChange={(value) => {
                              if (value) {
                                onWallpaperIdChange(String(item.id));
                                setPickerOpen(false);
                              } else {
                                onWallpaperIdChange("none");
                              }
                            }}
                            aria-label={`选择壁纸 ${item.name}`}
                          />
                        }
                      />
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <WallpaperPreviewDialog
        wallpaper={previewing}
        onOpenChange={(open) => !open && setPreviewing(null)}
      />
    </>
  );
}
