import type { ExternalCheckStatus, HealthStatus } from "@tvbox-hub/shared";

export type StatusTone = "default" | "ok" | "danger" | "warning" | "primary" | "outline";

/** 状态文案与 tone 的统一形态 */
export type StatusMeta = { tone: StatusTone; label: string };

/** 健康状态（站点健康、外部直播源健康）的唯一文案与 tone 映射 */
export const HEALTH_STATUS_META: Record<HealthStatus, StatusMeta> = {
  unknown: { tone: "default", label: "未测" },
  ok: { tone: "ok", label: "可用" },
  failed: { tone: "danger", label: "失效" },
};

/** 外部数据源地址级检测状态的唯一文案与 tone 映射 */
export const EXTERNAL_CHECK_STATUS_META: Record<ExternalCheckStatus, StatusMeta> = {
  unknown: { tone: "default", label: "未测" },
  ok: { tone: "ok", label: "可达" },
  fail: { tone: "danger", label: "失败" },
};
