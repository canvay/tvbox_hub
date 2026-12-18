import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * 列表页筛选/操作栏：搜索、筛选、批量操作、刷新统一容器。
 * 只负责布局，内部控件由页面按 FilterSelect / FilterInput 组合。
 */
export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {children}
    </div>
  );
}

/** 筛选栏中的搜索框宽度统一（避免各页手写宽度） */
export const filterSearchClass = "w-56";

/** 筛选栏中的下拉宽度统一 */
export const filterSelectClass = "w-36";
