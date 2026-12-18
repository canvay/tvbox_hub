import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

/** 命令面板旅程：搜索入口可打开、导航可跳转、主题命令可切换。 */
test("命令面板：打开、跳转与主题切换", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  // 顶栏搜索入口
  await page.getByRole("button", { name: /搜索/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  // 搜索并跳转到目标页
  await dialog.getByPlaceholder("输入命令或搜索页面…").fill("影视接口");
  await dialog.getByText("影视接口", { exact: true }).click();
  await expect(page).toHaveURL(/#\/sites$/);

  // Cmd+K 再次打开，切换主题
  await page.keyboard.press("Control+k");
  await expect(dialog).toBeVisible();
  await dialog.getByText("深色", { exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
});
