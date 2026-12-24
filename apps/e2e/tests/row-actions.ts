import { expect, type Locator, type Page } from "@playwright/test";

/** 打开行尾「...」菜单并点击指定操作 */
export async function clickRowAction(page: Page, row: Locator, action: string) {
  await row.getByRole("button", { name: /^操作/ }).click();
  // 详情页可能残留尚未卸载的菜单，取最新打开的菜单避免 strict mode 冲突
  const menu = page.getByRole("menu").last();
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: action, exact: true }).click();
  // 等菜单退场动画结束，避免紧接着再次点行操作时被尚未卸载的菜单吞掉
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** 行尾「...」菜单按钮 */
export function rowActionButton(row: Locator) {
  return row.getByRole("button", { name: /^操作/ });
}
