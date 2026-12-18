import { Tv } from "lucide-react";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

export function AppTitle() {
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          size="lg"
          className="gap-0 py-0 hover:bg-transparent active:bg-transparent"
        >
          <a
            href="#/overview"
            onClick={() => setOpenMobile(false)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-foreground text-background">
              <Tv className="size-4" />
            </span>
            <span className="grid min-w-0 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate font-bold">TVBox Hub</span>
              <span className="truncate text-xs text-muted-foreground">家庭配置中枢</span>
            </span>
          </a>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
