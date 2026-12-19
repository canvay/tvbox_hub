import {
  Flag,
  Globe,
  History,
  Image,
  Layers,
  LayoutDashboard,
  ListVideo,
  Package,
  Radio,
  Rss,
  Server,
  Settings,
  Tv,
} from "lucide-react";
import type { SidebarData } from "../types";

/**
 * 侧栏导航数据：单项分组直接平铺，分组内不嵌套子项。
 * internal 链接为 hash 路径（如 "#/overview"）；external 用完整 URL，新窗口打开。
 */
export const sidebarData: SidebarData = {
  user: { name: "管理员" },
  navGroups: [
    {
      title: "概览",
      items: [{ title: "概览", url: "#/overview", icon: LayoutDashboard }],
    },
    {
      title: "影视",
      items: [
        { title: "影视站点", url: "#/resourceSites", icon: Globe },
        { title: "影视接口", url: "#/sites", icon: Server },
        { title: "接口版本", url: "#/versions", icon: History },
        { title: "外部数据源", url: "#/external", icon: Rss, aliases: ["#/parse"] },
        { title: "解析", url: "#/parses", icon: Globe },
        { title: "接口方案", url: "#/profiles", icon: Layers },
      ],
    },
    {
      title: "直播",
      items: [
        { title: "频道分组", url: "#/liveGroups", icon: Tv },
        { title: "直播频道", url: "#/liveChannels", icon: Radio },
        { title: "外部直播源", url: "#/externalLiveSources", icon: Rss },
        { title: "直播方案", url: "#/liveSubscriptions", icon: ListVideo },
      ],
    },
    {
      title: "资源池",
      items: [
        { title: "Flags", url: "#/flags", icon: Flag },
        { title: "壁纸", url: "#/wallpapers", icon: Image },
        { title: "Spider Jar", url: "#/spiderJars", icon: Package },
      ],
    },
    {
      title: "系统",
      items: [{ title: "设置", url: "#/settings", icon: Settings }],
    },
  ],
};

/** internal hash 路径转 a 的 href；external（http(s)）原样返回 */
export function hrefFor(url: string): string {
  if (/^https?:\/\//.test(url) || url.startsWith("#")) return url;
  return `#${url}`;
}

/** hash 路由高亮：当前 hash 等于 url/别名，或是其子路径（如详情页） */
export function checkIsActive(url: string, aliases?: string[]): boolean {
  const current = window.location.hash;
  const candidates = [url, ...(aliases ?? [])].map((u) => (u.startsWith("#") ? u : `#${u}`));
  return candidates.some((c) => current === c || current.startsWith(`${c}/`));
}
