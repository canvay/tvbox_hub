import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import type { HealthStatus } from "@tvbox-hub/shared";
import { cn } from "@/lib/utils";

export type StatusTone = "default" | "ok" | "danger" | "warning" | "primary" | "outline";

/** 统一状态标签：健康/连通性等状态用同一套 Badge 变体，颜色含义跨页一致。 */
export function StatusBadge({
  tone = "default",
  children,
  className,
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Badge variant={tone} className={cn(className)}>
      {children}
    </Badge>
  );
}

const HEALTH_TONE: Record<HealthStatus, { tone: StatusTone; label: string }> = {
  unknown: { tone: "default", label: "未测" },
  ok: { tone: "ok", label: "可用" },
  failed: { tone: "danger", label: "失效" },
};

/** 健康状态标签：把共享 HealthStatus 映射为统一 tone 与文案。 */
export function HealthBadge({ status, className }: { status: HealthStatus; className?: string }) {
  const { tone, label } = HEALTH_TONE[status];
  return (
    <StatusBadge tone={tone} className={className}>
      {label}
    </StatusBadge>
  );
}
