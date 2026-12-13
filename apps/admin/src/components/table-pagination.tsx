import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const PAGE_SIZE_OPTIONS = [20, 50, 100];

/** 客户端分页：返回当前页切片与页码信息（页码越界自动收敛） */
export function paginate<T>(list: T[], page: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(list.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  return {
    items: list.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    pageCount,
  };
}

/**
 * 表格分页条：每页条数 + 页码 + 上一页/下一页。
 * 只有一页时不渲染（列表规模小时不占空间）。
 */
export function TablePagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  className,
}: {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  className?: string;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (pageCount <= 1) return null;
  const current = Math.min(Math.max(1, page), pageCount);

  return (
    <div className={cn("flex flex-wrap items-center gap-2 text-xs text-muted-foreground", className)}>
      <Select value={String(pageSize)} onValueChange={(v) => onPageSizeChange(Number(v))}>
        <SelectTrigger className="h-7 w-24" aria-label="每页条数">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PAGE_SIZE_OPTIONS.map((n) => (
            <SelectItem key={n} value={String(n)}>
              {n} 条/页
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="ml-auto tabular-nums">
        第 {current}/{pageCount} 页
      </span>
      <Button
        variant="secondary"
        size="sm"
        disabled={current <= 1}
        onClick={() => onPageChange(current - 1)}
      >
        上一页
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={current >= pageCount}
        onClick={() => onPageChange(current + 1)}
      >
        下一页
      </Button>
    </div>
  );
}
