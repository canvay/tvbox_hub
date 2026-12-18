import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

export function AppTitle() {
  const { toggleSidebar, setOpenMobile } = useSidebar();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          size="lg"
          className="gap-0 py-0 hover:bg-transparent active:bg-transparent"
        >
          <div className="flex w-full items-center gap-2">
            <a
              href="#/overview"
              onClick={() => setOpenMobile(false)}
              className="grid min-w-0 flex-1 text-left text-sm leading-tight"
            >
              <span className="truncate font-bold">TVBox Hub</span>
              <span className="truncate text-xs text-muted-foreground">家庭配置中枢</span>
            </a>
            <Button
              variant="ghost"
              size="icon-sm"
              className="max-md:scale-125"
              onClick={toggleSidebar}
              aria-label="切换侧栏"
            >
              <X className="md:hidden" />
              <Menu className="max-md:hidden" />
            </Button>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
