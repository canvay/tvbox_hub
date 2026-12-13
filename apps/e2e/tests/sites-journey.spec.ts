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

  await page.getByRole("link", { name: "站点" }).click();
  await expect(page.getByRole("button", { name: "添加站点" })).toBeVisible();
}

const SITE_NAME = "e2e测试采集站";

test("站点旅程：添加站点→入默认方案→配置可见→删除→配置移除", async ({ page }) => {
  await gotoSitesPage(page);

  // 添加站点（表单默认类型即 CMS JSON，无需点选；入池但不入任何方案）
  await page.getByRole("button", { name: "添加站点" }).click();
  await page.getByLabel("名称").fill(SITE_NAME);
  await page.getByLabel("接口地址").fill("https://e2e.example.com/api.php/provide/vod");
  await page.getByRole("button", { name: /确\s*定/ }).click();

  const row = page.getByRole("row", { name: new RegExp(SITE_NAME) });
  await expect(row).toBeVisible();
  await expect(row.getByText("CMS JSON")).toBeVisible();

  // 新站点不在默认方案中 → repo.json 不含
  const siteId = await page.evaluate(async () => {
    const res = await fetch("/api/sites");
    const body = (await res.json()) as { items: Array<{ id: number; name: string }> };
    return body.items.find((s) => s.name === "e2e测试采集站")!.id;
  });
  const cfg1 = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as { sites: Array<{ name: string }> };
  expect(cfg1.sites.some((s) => s.name === SITE_NAME)).toBe(false);

  // 加入默认方案成员 → repo.json 含
  const members1 = (await (
    await page.request.get("/api/profiles/default/members")
  ).json()) as { siteIds: number[] };
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [...members1.siteIds, siteId], channelIds: [], parseIds: [] },
  });
  const cfg2 = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as { sites: Array<{ name: string }> };
  expect(cfg2.sites.some((s) => s.name === SITE_NAME)).toBe(true);

  // 删除站点 → 成员关系级联消失 → repo.json 移除
  await row.getByRole("button", { name: "删除" }).click();
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: new RegExp(SITE_NAME) })).toHaveCount(0);
  const cfg3 = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as { sites: Array<{ name: string }> };
  expect(cfg3.sites.some((s) => s.name === SITE_NAME)).toBe(false);
});

test("爬虫源类型：表单自动识别、列表展示与按类型筛选", async ({ page }) => {
  await gotoSitesPage(page);

  await page.getByRole("button", { name: "添加站点" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名称").fill("e2e-JS爬虫");
  // 类型选 3 爬虫源 → 出现爬虫类型字段
  await dialog.locator("#site-type").click();
  await page.getByRole("option", { name: /3 · 爬虫源/ }).click();
  await expect(dialog.locator("#site-spider-type")).toBeVisible();
  // 非 URL 形式的 api 允许提交
  await dialog.getByLabel("接口地址").fill("./demo.js");
  // 按 api 自动推断为 JS
  await expect(dialog.locator("#site-spider-type")).toContainText("JavaScript 脚本");
  await dialog.getByRole("button", { name: /确\s*定/ }).click();

  const row = page.getByRole("row", { name: /e2e-JS爬虫/ });
  await expect(row).toBeVisible();
  await expect(row.getByText("JavaScript 脚本")).toBeVisible();

  // 按爬虫类型筛选
  await page.getByLabel("爬虫类型筛选").click();
  await page.getByRole("option", { name: "JavaScript 脚本" }).click();
  await expect(row).toBeVisible();
  await expect(page.getByRole("row", { name: /e2e测试采集站/ })).toHaveCount(0);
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
