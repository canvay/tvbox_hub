import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * 页面级标题区：标题 + 可选描述 + 右侧操作区。
 * 跨页统一结构，避免各页自己拼 h2 + 按钮行。
 */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
        {description && (
          <p
            className="truncate text-sm text-muted-foreground"
            title={typeof description === "string" ? description : undefined}
          >
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
