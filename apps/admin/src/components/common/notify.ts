import { toast } from "sonner";

/**
 * 操作反馈统一入口：成功/失败/警告文案统一走 sonner。
 * 页面不再各自决定 toast 的位置与样式（由全局 Toaster 统一）。
 */
export const notify = {
  success: (message: string) => toast.success(message),
  error: (message: string) => toast.error(message),
  warning: (message: string) => toast.warning(message),
  info: (message: string) => toast.info(message),
};
