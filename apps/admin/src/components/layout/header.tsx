import { useEffect, useState, type HTMLAttributes, type ReactNode } from "react";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

type HeaderProps = HTMLAttributes<HTMLElement> & {
  children?: ReactNode;
};

/** 顶栏：只放 SidebarTrigger + 工具区；面包屑与页面标题由页面自身承担。 */
export function Header({ className, children, ...props }: HeaderProps) {
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const onScroll = (event: Event) => {
      setOffset((event.target as HTMLElement).scrollTop);
    };
    const onDocumentScroll = () => {
      setOffset(document.documentElement.scrollTop || document.body.scrollTop);
    };
    // 内容区在 SidebarInset 内滚动，需监听该容器
    const inset = document.querySelector('[data-slot="sidebar-inset"]');
    inset?.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("scroll", onDocumentScroll, { passive: true });
    return () => {
      inset?.removeEventListener("scroll", onScroll);
      document.removeEventListener("scroll", onDocumentScroll);
    };
  }, []);

  const scrolled = offset > 10;

  return (
    <header
      className={cn(
        "sticky top-0 z-50 h-16 w-full",
        scrolled ? "shadow" : "shadow-none",
        className,
      )}
      {...props}
    >
      <div
        className={cn(
          "relative flex h-full items-center gap-3 p-4 sm:gap-4",
          scrolled &&
            "after:absolute after:inset-0 after:-z-10 after:bg-background/20 after:backdrop-blur-lg",
        )}
      >
        <SidebarTrigger variant="outline" className="max-md:scale-125" />
        <Separator orientation="vertical" className="h-6" />
        {children}
      </div>
    </header>
  );
}
