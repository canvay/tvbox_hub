import type { ElementType } from "react";

type BaseNavItem = {
  title: string;
  badge?: string;
  icon?: ElementType;
};

/** 叶子菜单项：hash 路径 + 可选别名与外部链接标记 */
export type NavLink = BaseNavItem & {
  url: string;
  /** internal 链接为 hash 路径；external 用 target="_blank" 打开 */
  external?: boolean;
  /** 额外匹配当前路由的别名，如 #/parse 归属 external */
  aliases?: string[];
  items?: never;
};

/** 一级菜单项：带二级菜单，自身不跳转 */
export type NavCollapsible = BaseNavItem & {
  items: NavLink[];
  url?: never;
};

export type NavItem = NavCollapsible | NavLink;

export type NavGroup = {
  title: string;
  items: NavItem[];
};

export type SidebarData = {
  user: { name: string; email?: string };
  navGroups: NavGroup[];
};
