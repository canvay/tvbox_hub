import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { checkIsActive, hrefFor } from "./data/sidebar-data";
import type { NavGroup as NavGroupProps, NavLink } from "./types";

function NavItems({ items }: { items: NavLink[] }) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenu>
      {items.map((item) => (
        <SidebarMenuItem key={item.url}>
          <SidebarMenuButton
            asChild
            isActive={checkIsActive(item.url, item.aliases)}
            tooltip={item.title}
          >
            <a
              href={hrefFor(item.url)}
              target={item.external ? "_blank" : undefined}
              rel={item.external ? "noreferrer" : undefined}
              onClick={() => setOpenMobile(false)}
            >
              {item.icon && <item.icon />}
              <span>{item.title}</span>
              {item.badge && (
                <Badge className="ml-auto rounded-full px-1 py-0 text-xs">{item.badge}</Badge>
              )}
            </a>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

export function NavGroup({ title, items }: NavGroupProps) {
  const [open, setOpen] = useState(true);

  // 单项分组（概览）直接平铺，不做可折叠壳
  if (items.length === 1) {
    return (
      <SidebarGroup>
        <SidebarGroupLabel>{title}</SidebarGroupLabel>
        <NavItems items={items} />
      </SidebarGroup>
    );
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="group/collapsible">
      <SidebarGroup>
        <CollapsibleTrigger asChild>
          <SidebarGroupLabel className="cursor-pointer">
            {title}
            <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
          </SidebarGroupLabel>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <NavItems items={items} />
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}
