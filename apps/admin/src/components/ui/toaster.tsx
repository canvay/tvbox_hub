import { Toaster as Sonner } from "sonner";

/**
 * 操作反馈 toast（替代原 antd message）。
 * 浅色主题（票 18 决定先只做浅色），位置固定在右上角，避开侧栏与表格主区。
 */
function Toaster() {
  return (
    <Sonner
      position="top-right"
      richColors
      closeButton
      toastOptions={{
        style: {
          fontSize: "13px",
        },
      }}
    />
  );
}

export { Toaster };
