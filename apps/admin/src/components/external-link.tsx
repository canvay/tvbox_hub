import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 后台里的地址链接：统一新标签页打开，并保留等宽字体与标题提示 */
export function ExternalLink({
  href,
  children,
  className,
  mono = true,
  title,
}: {
  href: string;
  children?: ReactNode;
  className?: string;
  /** 是否使用等宽字体，默认开启 */
  mono?: boolean;
  /** 悬停提示，默认显示 href */
  title?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title ?? href}
      className={cn(
        "cursor-pointer break-all text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        mono && "font-mono",
        className,
      )}
    >
      {children ?? href}
    </a>
  );
}
