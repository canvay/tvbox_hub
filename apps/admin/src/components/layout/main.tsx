import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type MainProps = HTMLAttributes<HTMLDivElement> & {
  fixed?: boolean;
  fluid?: boolean;
  children?: ReactNode;
};

/** 内容区：用 div 避免与 SidebarInset 的 main 元素嵌套。 */
export function Main({ fixed, className, fluid, children, ...props }: MainProps) {
  return (
    <div
      data-layout={fixed ? "fixed" : "auto"}
      className={cn(
        "flex min-h-0 flex-1 flex-col px-4 py-6 [&>div]:flex-1",
        fixed && "overflow-hidden",
        !fluid && "@7xl/content:mx-auto @7xl/content:w-full @7xl/content:max-w-7xl",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
