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
  await expect(row.getByText("3 · 爬虫源 / JS")).toBeVisible();

  // 再建一个 CMS JSON 站点，用于验证类型多选
  await page.getByRole("button", { name: "添加站点" }).click();
  const cmsDialog = page.getByRole("dialog");
  await cmsDialog.getByLabel("名称").fill("e2e-CMS筛选站");
  await cmsDialog.getByLabel("接口地址").fill("https://e2e-filter.example.com/api.php/provide/vod");
  await cmsDialog.getByRole("button", { name: /确\s*定/ }).click();
  const cmsRow = page.getByRole("row", { name: /e2e-CMS筛选站/ });
  await expect(cmsRow).toBeVisible();

  // 类型树形筛选：勾选爬虫类型子节点（自动选中 type=3 并细分）
  await page.getByLabel("类型筛选").click();
  await page.getByRole("checkbox", { name: "选择 JS" }).click();
  await expect(row).toBeVisible();
  await expect(cmsRow).toHaveCount(0);
  // 再勾选 CMS JSON 类型 → 多选同时显示两类
  await page.getByRole("checkbox", { name: "全选类型：1 · CMS JSON" }).click();
  await expect(cmsRow).toBeVisible();
  await expect(row).toBeVisible();
  // 清除筛选恢复全部
  await page.getByRole("button", { name: "清除筛选" }).click();
  await expect(cmsRow).toBeVisible();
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

test("批量操作：全选/反选与批量删除", async ({ page }) => {
  await gotoSitesPage(page);

  // 建两条站点用于批量操作
  for (const name of ["e2e批量甲", "e2e批量乙"]) {
    await page.getByRole("button", { name: "添加站点" }).click();
    await page.getByLabel("名称").fill(name);
    await page.getByLabel("接口地址").fill(`https://e2e.example.com/${name}.php`);
    await page.getByRole("button", { name: /确\s*定/ }).click();
  }
  const rowA = page.getByRole("row", { name: /e2e批量甲/ });
  const rowB = page.getByRole("row", { name: /e2e批量乙/ });
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();

  // 默认只读：无勾选框；开启批量操作后出现
  await expect(page.getByRole("checkbox", { name: "选择 e2e批量甲" })).toHaveCount(0);
  await page.getByRole("button", { name: "批量操作" }).click();
  const checkA = page.getByRole("checkbox", { name: "选择 e2e批量甲" });
  const checkB = page.getByRole("checkbox", { name: "选择 e2e批量乙" });
  await expect(checkA).not.toBeChecked();
  await expect(checkB).not.toBeChecked();

  // 全选 → 反选 → 单选一条
  await page.getByRole("button", { name: "全选", exact: true }).click();
  await expect(checkA).toBeChecked();
  await expect(checkB).toBeChecked();
  await page.getByRole("button", { name: "反选", exact: true }).click();
  await expect(checkA).not.toBeChecked();
  await expect(checkB).not.toBeChecked();
  await checkA.click();
  await expect(checkA).toBeChecked();
  await expect(checkB).not.toBeChecked();

  // 批量删除（只删勾选的一条）
  await page.getByRole("button", { name: "批量删除" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm.getByText(/已选的 1 个站点/)).toBeVisible();
  await confirm.getByRole("button", { name: "确定" }).click();
  await expect(rowA).toHaveCount(0);
  await expect(rowB).toBeVisible();
});

test("标签多选筛选：命中任一已选标签", async ({ page }) => {
  await gotoSitesPage(page);

  for (const [name, tag] of [
    ["e2e标签甲站", "e2e标签甲"],
    ["e2e标签乙站", "e2e标签乙"],
  ]) {
    await page.getByRole("button", { name: "添加站点" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("名称").fill(name);
    await dialog.getByPlaceholder("输入标签后回车，如：常用、爬虫").fill(tag);
    await dialog.getByRole("button", { name: "添加标签" }).click();
    await dialog.getByLabel("接口地址").fill(`https://e2e.example.com/${tag}.php`);
    await dialog.getByRole("button", { name: /确\s*定/ }).click();
  }
  const rowA = page.getByRole("row", { name: /e2e标签甲站/ });
  const rowB = page.getByRole("row", { name: /e2e标签乙站/ });
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();

  await page.getByRole("button", { name: "标签筛选" }).click();
  await page.getByRole("checkbox", { name: `选择标签 e2e标签甲` }).click();
  await expect(rowA).toBeVisible();
  await expect(rowB).toHaveCount(0);
  // 再选第二个标签 → 命中任一，两站都显示
  await page.getByRole("checkbox", { name: `选择标签 e2e标签乙` }).click();
  await expect(rowB).toBeVisible();
  await page.getByRole("button", { name: "清除标签筛选" }).click();
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();
});
