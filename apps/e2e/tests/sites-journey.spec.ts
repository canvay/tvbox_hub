import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 登录并进入站点管理页（票 03 起的旅程前置）
async function gotoSitesPage(page: import("@playwright/test").Page) {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  await page.getByRole("menuitem", { name: "站点管理" }).click();
  await expect(page.getByRole("button", { name: "添加站点" })).toBeVisible();
}

const SITE_NAME = "e2e测试采集站";

test("站点旅程：添加站点→出现在列表→停用→删除", async ({ page }) => {
  await gotoSitesPage(page);

  // 添加站点（表单默认类型即 CMS JSON，无需点选）
  await page.getByRole("button", { name: "添加站点" }).click();
  await page.getByLabel("名称").fill(SITE_NAME);
  await page.getByLabel("接口地址").fill("https://e2e.example.com/api.php/provide/vod");
  await page.getByRole("button", { name: /确\s*定/ }).click();

  const row = page.getByRole("row", { name: new RegExp(SITE_NAME) });
  await expect(row).toBeVisible();
  await expect(row.getByText("CMS JSON")).toBeVisible();

  // 停用开关 → 列表刷新后仍存在（数据保留，仅标记停用）
  await row.getByRole("switch").click();
  await expect(row.getByRole("switch")).not.toBeChecked();

  // 删除 → 行消失
  await row.getByRole("button", { name: "删除" }).click();
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: new RegExp(SITE_NAME) })).toHaveCount(0);
});

test("表单校验：URL 不合法时无法提交", async ({ page }) => {
  await gotoSitesPage(page);

  await page.getByRole("button", { name: "添加站点" }).click();
  await page.getByLabel("名称").fill("坏地址站");
  await page.getByLabel("接口地址").fill("不是URL");
  await page.getByRole("button", { name: /确\s*定/ }).click();

  await expect(page.getByText("必须是 http(s):// 开头的 URL")).toBeVisible();
  // 弹窗仍在，未提交
  await expect(page.getByRole("button", { name: /确\s*定/ })).toBeVisible();
});
