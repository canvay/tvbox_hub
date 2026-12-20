import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** 加载指示（替代原 antd Spin）：图标 + 可选文案 */
export function Spinner({ className, text }: { className?: string; text?: string }) {
  return (
    <div
      className={cn(
        "flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground",
        className,
      )}
    >
      <Loader2 className="size-4 animate-spin" />
      {text}
    </div>
  );
}
