import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * 站点图标：先显示站点名首字占位，favicon 加载完成后再切换为图片。
 * 无图标地址或加载失败都保持占位，避免空白与破图。
 */
export function SiteIcon({ url, name, host }: { url: string | null; name: string; host?: string }) {
  const favicon =
    url?.trim() ||
    (host ? `${/:\d+$/.test(host) ? "http" : "https"}://${host}/favicon.ico` : null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [favicon]);

  const placeholder = (
    <span
      title={name}
      aria-hidden
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm bg-muted text-[10px] font-semibold leading-none text-muted-foreground"
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );

  if (!favicon || failed) return placeholder;

  return (
    <span className="relative inline-flex size-4 shrink-0" title={name}>
      {!loaded && placeholder}
      <img
        src={favicon}
        alt=""
        aria-hidden
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={cn(
          "absolute inset-0 size-4 object-contain transition-opacity",
          loaded ? "opacity-100" : "opacity-0",
        )}
      />
    </span>
  );
}
