import { useCallback } from "react";
import { ArrowRight, Laptop, Moon, Sun } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useSearch } from "@/context/search-provider";
import { useTheme } from "@/context/theme-provider";
import { sidebarData, hrefFor } from "@/components/layout/data/sidebar-data";
import type { NavItem, NavLink } from "@/components/layout/types";

function collectLeafLinks(items: NavItem[]): NavLink[] {
  return items.flatMap((item) => (item.items ? item.items : [item]));
}

export function CommandMenu() {
  const { open, setOpen } = useSearch();
  const { setTheme } = useTheme();

  const runCommand = useCallback(
    (command: () => void) => {
      setOpen(false);
      command();
    },
    [setOpen],
  );

  return (
    <CommandDialog modal open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="输入命令或搜索页面…" />
      <CommandList>
        <ScrollArea type="hover" className="h-72 pe-1">
          <CommandEmpty>没有匹配结果</CommandEmpty>
          {sidebarData.navGroups.map((group) => (
            <CommandGroup key={group.title} heading={group.title}>
              {collectLeafLinks(group.items).map((item) => (
                <CommandItem
                  key={item.url}
                  value={item.title}
                  onSelect={() =>
                    runCommand(() => {
                      window.location.hash = hrefFor(item.url);
                    })
                  }
                >
                  <ArrowRight className="size-2 text-muted-foreground/80" />
                  {item.title}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
          <CommandSeparator />
          <CommandGroup heading="主题">
            <CommandItem onSelect={() => runCommand(() => setTheme("light"))}>
              <Sun /> 浅色
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setTheme("dark"))}>
              <Moon className="scale-90" /> 深色
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setTheme("system"))}>
              <Laptop /> 跟随系统
            </CommandItem>
          </CommandGroup>
        </ScrollArea>
      </CommandList>
    </CommandDialog>
  );
}
