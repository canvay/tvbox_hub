import type { ReactNode } from "react";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthActionsProvider } from "@/components/layout/auth-actions";
import { LayoutProvider } from "@/context/layout-provider";
import { SearchProvider } from "@/context/search-provider";

/** Storybook 专用：给壳组件提供与 App 入口一致的上下文。 */
export function ShellProviders({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider>
      <AuthActionsProvider logout={async () => {}}>
        <LayoutProvider>
          <SearchProvider>
            <SidebarProvider defaultOpen>
              <div className="flex h-[80vh] w-full overflow-hidden rounded-lg border border-border bg-background">
                {children}
              </div>
            </SidebarProvider>
          </SearchProvider>
        </LayoutProvider>
      </AuthActionsProvider>
    </TooltipProvider>
  );
}
