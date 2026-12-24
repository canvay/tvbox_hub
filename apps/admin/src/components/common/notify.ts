import { toast } from "sonner";

/**
 * 操作反馈统一入口：成功/失败/警告文案统一走 sonner。
 * 页面不再各自决定 toast 的位置与样式（由全局 Toaster 统一）。
 */
export type NotifyOptions = {
  duration?: number;
  action?: { label: string; onClick: () => void };
};

export const notify = {
  success: (message: string, options?: NotifyOptions) => toast.success(message, options),
  error: (message: string, options?: { duration?: number }) => toast.error(message, options),
  warning: (message: string, options?: { duration?: number }) => toast.warning(message, options),
  info: (message: string, options?: { duration?: number }) => toast.info(message, options),
  /** 导入完成后清空堆积的 toast，避免遮挡页头操作按钮 */
  dismissAll: () => toast.dismiss(),
};
