/**
 * User-Agent 策略：按请求用途分两类。
 *
 * - 站点首页/页面抓取要模拟真实浏览器，站点才会返回完整 HTML（名称与图标提取依赖它）。
 * - 配置、接口、直播订阅、播放线路、爬虫规则等由 TVBox 客户端实际请求的地址用客户端 UA；
 *   刻意不含 Linux / Android / Macintosh 等平台关键词，避免被源站按 UA 导流到导航页。
 */

/** 站点抓取：模拟真实浏览器（移动端 Chrome） */
export const BROWSER_UA =
  "Mozilla/5.0 (Linux; Android 13; SM-S908B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

/** 配置/接口/直播订阅/播放线路/爬虫规则：模拟 TVBox 客户端 */
export const TVBOX_UA = "Mozilla/5.0 (TVBox Hub; okhttp/3.15)";

/**
 * 导流回退候选：命中 HTML 导航页时依次尝试（见 config-fetch.ts）。
 * tag 用于 via 标注，便于后台看出发生了 UA 回退。
 */
export const UA_FALLBACKS = [
  { ua: "okhttp/3.15", tag: "okhttp" },
  {
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    tag: "浏览器 UA",
  },
];
