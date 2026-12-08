import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

const SITE_NAME = "e2e版本站";

async function login(page: import("@playwright/test").Page) {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();
}

test("版本管理端点受登录保护", async ({ request }) => {
  const res = await request.get("/api/config-versions");
  expect(res.status()).toBe(401);
  // repo.json 仍公开
  expect((await request.get("/api/config/repo.json")).status()).toBe(200);
});

test("版本旅程：生成版本→停用站点→回滚→站点恢复启用", async ({ page }) => {
  await login(page);

  // 添加站点（默认启用）
  await page.getByRole("menuitem", { name: "站点管理" }).click();
  await page.getByRole("button", { name: "添加站点" }).click();
  await page.getByLabel("名称").fill(SITE_NAME);
  await page
    .getByLabel("接口地址")
    .fill("https://ver.example.com/api.php/provide/vod");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.getByRole("row", { name: new RegExp(SITE_NAME) });
  await expect(row).toBeVisible();

  // 生成版本
  await page.getByRole("menuitem", { name: "配置版本" }).click();
  await page.getByRole("button", { name: "生成版本" }).click();
  const versionRow = page
    .getByRole("row", { name: new RegExp(SITE_NAME) })
    .or(page.locator("tr", { hasText: /#\d+/ }));
  await expect(versionRow.first()).toBeVisible();

  // 停用站点（制造与快照的差异）
  await page.getByRole("menuitem", { name: "站点管理" }).click();
  await row.getByRole("switch").click();
  await expect(row.getByRole("switch")).not.toBeChecked();

  // 回滚到最新快照（数据行第一行；表头行也是 role=row，需排除）
  await page.getByRole("menuitem", { name: "配置版本" }).click();
  await page.getByRole("row", { name: /#\d+/ }).first().getByRole("button", { name: "回滚" }).click();
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByText(/已回滚/)).toBeVisible();

  // 站点恢复启用
  await page.getByRole("menuitem", { name: "站点管理" }).click();
  await expect(row.getByRole("switch")).toBeChecked();

  // 查看手动快照（列表倒序：第一行是回滚自动快照——站点已停用不在其中；第二行才是）
  await page.getByRole("menuitem", { name: "配置版本" }).click();
  await page.getByRole("row", { name: /#\d+/ }).nth(1).getByRole("button", { name: "查看" }).click();
  const json = await page.getByTestId("version-json").innerText();
  expect(json).toContain(SITE_NAME);
});
