import {
  Globe,
  Image,
  Layers,
  LayoutDashboard,
  ListVideo,
  Package,
  Radio,
  Rss,
  Server,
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
      title: "影视资源",
      items: [
        { title: "影视站点", url: "#/resourceSites", icon: Globe },
        { title: "影视接口", url: "#/sites", icon: Server },
        { title: "视频解析", url: "#/parses", icon: Globe },
        { title: "爬虫包", url: "#/spiderJars", icon: Package },
      ],
    },
    {
      title: "直播资源",
      items: [
        { title: "频道分组", url: "#/liveGroups", icon: Tv },
        { title: "直播频道", url: "#/liveChannels", icon: Radio },
      ],
    },
    {
      title: "制作配方",
      items: [
        { title: "配置方案", url: "#/profiles", icon: Layers },
        { title: "直播方案", url: "#/liveSubscriptions", icon: ListVideo },
      ],
    },
    {
      title: "外部配方",
      items: [
        { title: "外部配置接口", url: "#/external", icon: Rss, aliases: ["#/parse"] },
        { title: "外部直播接口", url: "#/externalLiveSources", icon: Rss },
      ],
    },
    {
      title: "其他",
      items: [{ title: "壁纸", url: "#/wallpapers", icon: Image }],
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
