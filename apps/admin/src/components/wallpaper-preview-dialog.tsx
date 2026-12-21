import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ExternalLink } from "@/components/external-link";

/** 壁纸大图预览弹窗（壁纸页、方案外观页共用） */
export function WallpaperPreviewDialog({
  wallpaper,
  onOpenChange,
}: {
  wallpaper: { name: string; url: string } | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={wallpaper !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-8">{wallpaper?.name}</DialogTitle>
        </DialogHeader>
        {wallpaper && (
          <div className="flex flex-col gap-3">
            <div className="flex max-h-(--preview-media-max-height) items-center justify-center overflow-hidden rounded-base border border-border bg-muted">
              <img
                src={wallpaper.url}
                alt={wallpaper.name}
                className="max-h-(--preview-media-max-height) w-full object-contain"
              />
            </div>
            <ExternalLink href={wallpaper.url} className="text-xs" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
