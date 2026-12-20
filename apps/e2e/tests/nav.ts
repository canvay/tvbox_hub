import type { Page } from "@playwright/test";

/** 二级菜单项 → 所属一级菜单 */
const PARENT_BY_CHILD: Record<string, string> = {
  影视站点: "影视",
  影视接口: "影视",
  视频解析: "影视",
  爬虫包: "影视",
  频道分组: "直播",
  直播频道: "直播",
  配置方案: "内部",
  直播方案: "内部",
  配置接口: "外部",
  直播接口: "外部",
};

/** 展开一级菜单后点击二级菜单链接（一级菜单默认收起） */
export async function clickNavLink(page: Page, name: string) {
  const parent = PARENT_BY_CHILD[name];
  if (parent) {
    const trigger = page.getByRole("button", { name: parent, exact: true });
    if ((await trigger.getAttribute("data-state")) === "closed") {
      await trigger.click();
    }
  }
  await page.getByRole("link", { name, exact: true }).click();
}
