import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import type { ExternalCheckStatus, HealthStatus, ListingStatus } from "@tvbox-hub/shared";
import { cn } from "@/lib/utils";
import {
  EXTERNAL_CHECK_STATUS_META,
  HEALTH_STATUS_META,
  LISTING_STATUS_META,
  type StatusTone,
} from "./status-badge-meta";

export type { StatusMeta, StatusTone } from "./status-badge-meta";

/** 统一状态标签：健康/连通性等状态用同一套 Badge 变体，颜色含义跨页一致。 */
export function StatusBadge({
  tone = "default",
  children,
  className,
  title,
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <Badge variant={tone} className={cn(className)} title={title}>
      {children}
    </Badge>
  );
}

/** 健康状态标签：把共享 HealthStatus 映射为统一 tone 与文案。 */
export function HealthBadge({ status, className }: { status: HealthStatus; className?: string }) {
  const meta = HEALTH_STATUS_META[status] ?? HEALTH_STATUS_META.unknown;
  return (
    <StatusBadge tone={meta.tone} className={className}>
      {meta.label}
    </StatusBadge>
  );
}

/** 上架 / 下架状态标签：上架 = ok 绿、下架 = default 灰，文案集中定义。 */
export function ListingStatusBadge({
  status,
  className,
}: {
  status: ListingStatus;
  className?: string;
}) {
  const meta = LISTING_STATUS_META[status] ?? LISTING_STATUS_META.unlisted;
  return (
    <StatusBadge tone={meta.tone} className={className}>
      {meta.label}
    </StatusBadge>
  );
}

/** 外部配置源地址可达性标签（未测 / 可达 / 失败）。 */
export function ExternalCheckBadge({
  status,
  className,
}: {
  status: ExternalCheckStatus;
  className?: string;
}) {
  const meta = EXTERNAL_CHECK_STATUS_META[status] ?? EXTERNAL_CHECK_STATUS_META.unknown;
  return (
    <StatusBadge tone={meta.tone} className={className}>
      {meta.label}
    </StatusBadge>
  );
}

/** 单条播放线路的连通性标签（连通 / 不通）。 */
export function ConnectivityBadge({ ok, className }: { ok: boolean; className?: string }) {
  return (
    <StatusBadge tone={ok ? "ok" : "danger"} className={className}>
      {ok ? "连通" : "不通"}
    </StatusBadge>
  );
}

/** 频道多条线路的连通性汇总标签：全部连通才为 ok。 */
export function ConnectivitySummaryBadge({
  okCount,
  total,
  className,
}: {
  okCount: number;
  total: number;
  className?: string;
}) {
  const allOk = total > 0 && okCount === total;
  return (
    <StatusBadge tone={allOk ? "ok" : "danger"} className={className}>
      {okCount}/{total} 通
    </StatusBadge>
  );
}

/** 批量站点检测结果标签（可用 + 延迟 / 失效 + 原因）。 */
export function SiteCheckBadge({
  ok,
  latencyMs,
  reason,
  className,
}: {
  ok: boolean;
  latencyMs: number;
  reason: string | null;
  className?: string;
}) {
  return ok ? (
    <StatusBadge tone="ok" className={className}>
      可用 {latencyMs}ms
    </StatusBadge>
  ) : (
    <StatusBadge tone="danger" className={className} title={reason ?? undefined}>
      失效：{reason}
    </StatusBadge>
  );
}

/** 服务端状态标签（概览页状态行）。 */
export function ServerStatusBadge({ ok, className }: { ok: boolean; className?: string }) {
  return (
    <StatusBadge tone={ok ? "ok" : "danger"} className={className}>
      {ok ? "正常" : "异常"}
    </StatusBadge>
  );
}
