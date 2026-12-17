import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

/** 面包屑旅程：顶层页分组链、详情页实体名与父链回列表、#/parse 子页链路 */
test("面包屑：全站层级、详情实体名与父链导航", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  const bc = page.locator('nav[aria-label="面包屑"]');

  // 顶层页：首页 › 概览
  await expect(bc.getByText("首页", { exact: true })).toBeVisible();
  await expect(bc.locator('[aria-current="page"]')).toHaveText("概览");

  // 分组链：影视接口属于「资源管理」
  await page.getByRole("link", { name: "影视接口", exact: true }).click();
  await expect(bc.getByText("资源管理", { exact: true })).toBeVisible();
  await expect(bc.locator('[aria-current="page"]')).toHaveText("影视接口");

  // 详情页：末段为实体名，父链回列表
  await page.getByRole("link", { name: "外部数据源" }).click();
  await page.getByRole("button", { name: /新增外部数据源/ }).click();
  const srcModal = page.getByRole("dialog");
  await srcModal.getByPlaceholder("如：儿童模式源").fill("e2e面包屑源");
  await srcModal.getByPlaceholder("https://example.com/config.json").fill(
    "http://localhost:3198/config.json",
  );
  await srcModal.getByRole("button", { name: "确定" }).click();
  await page.getByRole("row", { name: /e2e面包屑源/ }).getByRole("button", { name: "查看详情" }).click();
  await expect(page).toHaveURL(/\/#\/external\/\d+/);
  await expect(bc.locator('[aria-current="page"]')).toHaveText("e2e面包屑源");
  await expect(bc.getByText("配置管理", { exact: true })).toBeVisible();
  await bc.getByRole("link", { name: "外部数据源", exact: true }).click();
  await expect(page).toHaveURL(/#\/external$/);

  // 外部直播源详情：同样末段为实体名
  await page.getByRole("link", { name: "外部直播源" }).click();
  await page.getByRole("button", { name: "添加外部直播源" }).click();
  await page.getByLabel("名称").fill("e2e面包屑直播");
  // 同一 stub 路径加查询参数：既避开外部直播源旅程的 URL 唯一约束，也不撞 config.json 里的 live 条目
  await page.getByLabel("订阅地址").fill("http://localhost:3198/e2e-source.txt?breadcrumb=1");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await page.locator("tbody tr", { hasText: "e2e面包屑直播" }).getByRole("button", { name: "查看详情" }).click();
  await expect(bc.locator('[aria-current="page"]')).toHaveText("e2e面包屑直播");
  await bc.getByRole("link", { name: "外部直播源", exact: true }).click();
  await expect(page).toHaveURL(/#\/externalLiveSources$/);

  // #/parse：末段为「从地址解析」
  await page.evaluate(() => {
    window.location.hash = "#/parse";
  });
  await expect(bc.locator('[aria-current="page"]')).toHaveText("从地址解析");
  await expect(bc.getByRole("link", { name: "外部数据源", exact: true })).toBeVisible();
});
