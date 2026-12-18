import { test, expect, type Page } from "@playwright/test";

/**
 * 关键页统一结构回归：只断言内容区渲染，不做截图比对。
 * 项目视觉仍在改版中，截图基线暂时移除，待视觉定稿后再恢复。
 */
async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
}

const PAGE_HASHES = [
  "#/overview",
  "#/sites",
  "#/versions",
  "#/externalLiveSources",
  "#/settings",
] as const;

test("关键页统一结构", async ({ page }) => {
  await openApp(page);
  for (const hash of PAGE_HASHES) {
    await page.goto(`/${hash}`);
    // 统一结构：内容区渲染；标题由页面自身 PageHeader 承担，顶栏不再有 h1
    await expect(page.locator("main")).toBeVisible();
  }
});
