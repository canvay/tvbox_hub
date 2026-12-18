import type { HTMLAttributes, ReactNode } from "react";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

type HeaderProps = HTMLAttributes<HTMLElement> & {
  fixed?: boolean;
  children?: ReactNode;
};

/** 顶栏：只放 SidebarTrigger + 工具区；面包屑与页面标题由页面自身承担。 */
export function Header({ className, fixed, children, ...props }: HeaderProps) {
  return (
    <header
      className={cn("z-50 h-16", fixed && "header-fixed sticky top-0 w-[inherit]", className)}
      {...props}
    >
      <div className="relative flex h-full items-center gap-3 p-4 sm:gap-4">
        <SidebarTrigger variant="outline" className="max-md:scale-125" />
        <Separator orientation="vertical" className="h-6" />
        {children}
      </div>
    </header>
  );
}
