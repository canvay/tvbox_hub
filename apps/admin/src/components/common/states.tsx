import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

/** 统一空态：用 shadcn Empty，避免各页手写「还没有 XX」。 */
export function StateEmpty({
  title = "暂无数据",
  description,
  action,
  className,
}: {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Empty className={cn("py-10", className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <AlertCircle />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

/** 统一加载态：表格骨架行，避免各页手写 animate-pulse。 */
export function StateLoading({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)} aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

/** 行内加载提示：用 Spinner，按钮加载态请用 Spinner + disabled 组合。 */
export function StateSpinner({ text, className }: { text?: string; className?: string }) {
  return <Spinner text={text} className={className} />;
}

/** 统一错误态：用 shadcn Alert，带可选重试按钮。 */
export function StateError({
  title = "加载失败",
  message,
  onRetry,
  className,
}: {
  title?: string;
  message: ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <Alert variant="danger" className={cn(className)}>
      <AlertCircle />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-2">
        <span>{message}</span>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            重试
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
