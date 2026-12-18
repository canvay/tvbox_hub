import type { ElementType } from "react";

/**
 * 导航项扁平结构：hash 路径 + 可选别名与外部链接标记。
 * 当前分组内不嵌套子项，故只保留 NavLink 一种形态。
 */
export type NavLink = {
  title: string;
  url: string;
  icon?: ElementType;
  badge?: string;
  /** internal 链接为 hash 路径；external 用 target="_blank" 打开 */
  external?: boolean;
  /** 额外匹配当前路由的别名，如 #/parse 归属 external */
  aliases?: string[];
};

export type NavGroup = {
  title: string;
  items: NavLink[];
};

export type SidebarData = {
  user: { name: string; email?: string };
  navGroups: NavGroup[];
};
