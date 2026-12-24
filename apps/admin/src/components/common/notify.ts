import { toast } from "sonner";
import { formatImportSkipDetail, type ImportSkippedDuplicate } from "@tvbox-hub/shared";

/**
 * 操作反馈统一入口：成功/失败/警告文案统一走 sonner。
 * 页面不再各自决定 toast 的位置与样式（由全局 Toaster 统一）。
 */
export const notify = {
  success: (message: string, description?: string) =>
    toast.success(message, description ? { description } : undefined),
  error: (message: string, description?: string) =>
    toast.error(message, description ? { description } : undefined),
  warning: (message: string, description?: string) =>
    toast.warning(message, description ? { description } : undefined),
  info: (message: string, description?: string) =>
    toast.info(message, description ? { description } : undefined),
};

/** 跳过明细的可读文本：给出命中的身份字段值与已有条目定位，便于用户定位重复数据 */
export function formatImportSkipDetails(
  details: ImportSkippedDuplicate[],
  limit = 5,
): string | undefined {
  if (details.length === 0) return undefined;
  const lines = details.slice(0, limit).map(formatImportSkipDetail);
  if (details.length > limit) lines.push(`…等共 ${details.length} 条`);
  return lines.join("\n");
}
