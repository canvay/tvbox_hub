import type { ReactNode } from "react";
import { Search } from "@/components/search";
import { ThemeSwitch } from "@/components/theme-switch";
import { Header } from "./header";
import { Main } from "./main";

type PageShellProps = {
  children: ReactNode;
  className?: string;
  fixed?: boolean;
  fluid?: boolean;
};

/**
 * 页面外壳：统一渲染顶栏（SidebarTrigger + 搜索 + 主题切换）与内容区。
 * 顶栏不含面包屑与页面标题——标题由页面自身的 PageHeader 承担（ADR-0011）。
 */
export function PageShell({ children, className, fixed, fluid }: PageShellProps) {
  return (
    <>
      <Header>
        <Search className="ml-auto" />
        <ThemeSwitch />
      </Header>
      <Main className={className} fixed={fixed} fluid={fluid}>
        {children}
      </Main>
    </>
  );
}
