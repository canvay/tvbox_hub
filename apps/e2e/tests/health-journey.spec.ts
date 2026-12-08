import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 登录并进入站点管理页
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

async function addSite(
  page: import("@playwright/test").Page,
  name: string,
  url: string,
) {
  await page.getByRole("button", { name: "添加站点" }).click();
  await page.getByLabel("名称").fill(name);
  await page.getByLabel("接口地址").fill(url);
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
}

test("测活旅程：可用站点变绿、失效站点变红、健康记录可查", async ({ page }) => {
  await gotoSitesPage(page);

  // 可达上游：stub-upstream.mjs 提供的 maccms 形状 JSON（默认 type 1）
  await addSite(page, "e2e好站", "http://localhost:3198/api.php/provide/vod");
  const goodRow = page.getByRole("row", { name: /e2e好站/ });
  await goodRow.getByRole("button", { name: "测活" }).click();
  await expect(goodRow.getByText("可用")).toBeVisible();
  // 最近测活列显示延迟
  await expect(goodRow.getByText(/\d+ms/)).toBeVisible();

  // 必败上游：.invalid 保留 TLD，DNS 必然失败
  await addSite(page, "e2e坏站", "https://e2e-unreachable.invalid/api.php/provide/vod");
  const badRow = page.getByRole("row", { name: /e2e坏站/ });
  await badRow.getByRole("button", { name: "测活" }).click();
  await expect(badRow.getByText("失效")).toBeVisible();

  // 健康记录：好站应有一条"可用"记录（点健康标记或"记录"按钮均可打开）
  await goodRow.getByRole("button", { name: "记录" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("测活记录：e2e好站")).toBeVisible();
  await expect(dialog.getByText("可用")).toBeVisible();
  await expect(dialog.getByText(/ms$/)).toBeVisible();
});
