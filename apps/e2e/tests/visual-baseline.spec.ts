import { test, expect, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

/**
 * 视觉规范回归：统一结构断言 + 静态页截图基线（票 4/5）。
 * 截图只取设置页——它不依赖共享库里的可变数据，全量套件中也能稳定复现。
 * 基线变更用 `pnpm exec playwright test visual-baseline --update-snapshots` 重新生成。
 */
async function login(page: Page) {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
}

const PAGES = [
  { name: "overview", hash: "#/overview" },
  { name: "sites", hash: "#/sites" },
  { name: "versions", hash: "#/versions" },
  { name: "external-live-sources", hash: "#/externalLiveSources" },
  { name: "settings", hash: "#/settings" },
] as const;

test("关键页统一结构 + 设置页视觉基线", async ({ page }) => {
  await login(page);
  for (const { name, hash } of PAGES) {
    await page.goto(`/${hash}`);
    const main = page.locator("main");
    await expect(main).toBeVisible();
    // 统一结构：每页都有面包屑 + 标题，内容区可滚动
    await expect(page.locator("header").getByRole("heading", { level: 1 })).toBeVisible();
    if (name === "settings") {
      await expect(main).toHaveScreenshot("visual-settings.png", { animations: "disabled" });
    }
  }
});
