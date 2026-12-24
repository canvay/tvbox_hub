import { clickNavLink } from "./nav";
import { test, expect } from "@playwright/test";
import { clickRowAction } from "./row-actions";

// 进入站点管理页（检测粒度在真实站点）
async function gotoResourceSitesPage(page: import("@playwright/test").Page) {
  await page.goto("/");
  await clickNavLink(page, "影视站点");
  await expect(page.getByRole("button", { name: "添加" })).toBeVisible();
}

async function addResourceSite(page: import("@playwright/test").Page, host: string, name: string) {
  await page.getByRole("button", { name: "添加" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Host").fill(host);
  await dialog.getByLabel("站点名称").fill(name);
  await dialog.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
}

test("检测旅程：站点可用变绿、失效变红、健康记录可查", async ({ page }) => {
  await gotoResourceSitesPage(page);

  // 可达上游：stub-upstream.mjs 提供 maccms 形状 JSON；检测只看 host 连通性
  await addResourceSite(page, "127.0.0.1:3198", "e2e好站");
  const goodRow = page.getByRole("row", { name: /e2e好站/ });
  await clickRowAction(page, goodRow, "检测");
  await expect(goodRow.getByText("可用")).toBeVisible();
  // 延迟独立成列、默认隐藏，视图菜单开启后展示
  await page.getByRole("button", { name: "视图" }).click();
  await page.getByRole("menuitemcheckbox", { name: "延迟" }).click();
  await page.keyboard.press("Escape");
  await expect(goodRow.getByText(/\d+ms/)).toBeVisible();

  // 必败上游：本地未监听端口，连接立即拒绝；不走真实 DNS、不占 8s 探测超时
  await addResourceSite(page, "127.0.0.1:3197", "e2e坏站");
  const badRow = page.getByRole("row", { name: /e2e坏站/ });
  await clickRowAction(page, badRow, "检测");
  await expect(badRow.getByText("失效")).toBeVisible();

  await goodRow.getByRole("button", { name: "查看检测记录" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("检测记录：e2e好站")).toBeVisible();
  await expect(dialog.getByText("可用")).toBeVisible();
});
