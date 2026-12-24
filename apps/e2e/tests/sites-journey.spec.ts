import { clickNavLink } from "./nav";
import { test, expect, type Page } from "@playwright/test";
import { clickRowAction } from "./row-actions";

/** 分面筛选器：打开、选/取消一个选项、关闭 */
async function openFacet(page: Page, title: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) !== "open") await trigger.click();
}
async function closeFacet(page: Page, title: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) === "open") await trigger.click();
}

// 进入站点管理页（票 03 起的旅程前置）
async function gotoSitesPage(page: import("@playwright/test").Page) {
  await page.goto("/");

  await clickNavLink(page, "影视接口");
  await expect(page.getByRole("button", { name: "添加" })).toBeVisible();
}

const SITE_NAME = "e2e测试采集站";

test("站点旅程：添加站点→入默认方案→配置可见→删除→配置移除", async ({ page }) => {
  await gotoSitesPage(page);

  // 添加站点（表单默认类型即 CMS JSON，无需点选；入池但不入任何方案）
  await page.getByRole("button", { name: "添加" }).click();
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
  const cfg1 = (await (await page.request.get("/api/config/repo.json")).json()) as {
    sites: Array<{ name: string }>;
  };
  expect(cfg1.sites.some((s) => s.name === SITE_NAME)).toBe(false);

  // 加入默认方案成员 → repo.json 含
  const members1 = (await (await page.request.get("/api/profiles/default/members")).json()) as {
    siteIds: number[];
  };
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [...members1.siteIds, siteId], channelIds: [], parseIds: [] },
  });
  const cfg2 = (await (await page.request.get("/api/config/repo.json")).json()) as {
    sites: Array<{ name: string }>;
  };
  expect(cfg2.sites.some((s) => s.name === SITE_NAME)).toBe(true);

  // 删除站点 → 成员关系级联消失 → repo.json 移除
  await clickRowAction(page, row, "删除");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: new RegExp(SITE_NAME) })).toHaveCount(0);
  const cfg3 = (await (await page.request.get("/api/config/repo.json")).json()) as {
    sites: Array<{ name: string }>;
  };
  expect(cfg3.sites.some((s) => s.name === SITE_NAME)).toBe(false);
});

test("爬虫源类型：表单自动识别、列表展示与按类型筛选", async ({ page }) => {
  await gotoSitesPage(page);

  await page.getByRole("button", { name: "添加" }).click();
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

  // Jar 包选项只对 java 类型显示：type=3 但非 java 的接口不应出现该字段
  await clickRowAction(page, row, "编辑");
  await expect(page.locator("#site-jar")).toHaveCount(0);
  await page.getByRole("button", { name: /取\s*消/ }).click();

  // 再建一个 CMS JSON 站点，用于验证类型多选
  await page.getByRole("button", { name: "添加" }).click();
  const cmsDialog = page.getByRole("dialog");
  await cmsDialog.getByLabel("名称").fill("e2e-CMS筛选站");
  await cmsDialog.getByLabel("接口地址").fill("https://e2e-filter.example.com/api.php/provide/vod");
  await cmsDialog.getByRole("button", { name: /确\s*定/ }).click();
  const cmsRow = page.getByRole("row", { name: /e2e-CMS筛选站/ });
  await expect(cmsRow).toBeVisible();

  // 类型树形筛选：勾选爬虫类型 JS（自动选中 type=3 并细分）
  await openFacet(page, "类型");
  await page.getByRole("checkbox", { name: "选择 JS" }).click();
  await closeFacet(page, "类型");
  await expect(row).toBeVisible();
  await expect(cmsRow).toHaveCount(0);
  // 再勾选 CMS JSON 类型 → 多选同时显示两类
  await openFacet(page, "类型");
  await page.getByRole("checkbox", { name: "全选类型：1 · CMS JSON" }).click();
  await closeFacet(page, "类型");
  await expect(cmsRow).toBeVisible();
  await expect(row).toBeVisible();
  // 清除筛选恢复全部
  await openFacet(page, "类型");
  await page.getByRole("button", { name: "清除筛选" }).click();
  await closeFacet(page, "类型");
  await expect(cmsRow).toBeVisible();
});

test("表单校验：URL 不合法时无法提交", async ({ page }) => {
  await gotoSitesPage(page);

  await page.getByRole("button", { name: "添加" }).click();
  await page.getByLabel("名称").fill("坏地址站");
  const urlInput = page.getByLabel("接口地址");
  await urlInput.fill("不是URL");
  await page.getByRole("button", { name: /确\s*定/ }).click();

  await expect(page.getByText("必须是 http(s):// 开头的 URL")).toBeVisible();
  await expect(urlInput).toHaveAttribute("aria-invalid", "true");
  await expect(urlInput).toHaveAttribute("aria-describedby", "site-url-error");
  const urlError = page.locator("#site-url-error");
  await expect(urlError).toHaveAttribute("role", "alert");
  await expect(urlError).toHaveText("必须是 http(s):// 开头的 URL");
  // 弹窗仍在，未提交
  await expect(page.getByRole("button", { name: /确\s*定/ })).toBeVisible();
});

test("批量操作：全选/反选与批量删除", async ({ page }) => {
  await gotoSitesPage(page);

  // 建两条站点用于批量操作
  for (const name of ["e2e批量甲", "e2e批量乙"]) {
    await page.getByRole("button", { name: "添加" }).click();
    await page.getByLabel("名称").fill(name);
    await page.getByLabel("接口地址").fill(`https://e2e.example.com/${name}.php`);
    await page.getByRole("button", { name: /确\s*定/ }).click();
  }
  const rowA = page.getByRole("row", { name: /e2e批量甲/ });
  const rowB = page.getByRole("row", { name: /e2e批量乙/ });
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();

  // 勾选框常驻；未勾选时无底部气泡
  const checkA = page.getByRole("checkbox", { name: "选择 e2e批量甲" });
  const checkB = page.getByRole("checkbox", { name: "选择 e2e批量乙" });
  await expect(checkA).not.toBeChecked();
  await expect(checkB).not.toBeChecked();
  await expect(page.locator('[role="toolbar"]')).toHaveCount(0);

  // 表头「全选本页」→ 再点一次取消
  await page.getByRole("checkbox", { name: "全选本页" }).click();
  await expect(checkA).toBeChecked();
  await expect(checkB).toBeChecked();
  await page.getByRole("checkbox", { name: "全选本页" }).click();
  await expect(checkA).not.toBeChecked();
  await expect(checkB).not.toBeChecked();

  // 单选一条 → 底部气泡出现
  await checkA.click();
  await expect(checkA).toBeChecked();
  await expect(checkB).not.toBeChecked();
  await expect(page.locator('[role="toolbar"]')).toBeVisible();

  // 批量删除（只删勾选的一条）
  await page.locator('[role="toolbar"]').getByRole("button", { name: "批量删除" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm.getByText(/已选的 1 个站点接口/)).toBeVisible();
  await confirm.getByRole("button", { name: "确定" }).click();
  await expect(rowA).toHaveCount(0);
  await expect(rowB).toBeVisible();
});

test("#190 影视接口页按所属站点名称模糊筛选与清空恢复", async ({ page }) => {
  const createResourceSite = async (host: string, name: string) => {
    const res = await page.request.post("/api/resource-sites", { data: { host, name } });
    expect(res.status(), `创建站点失败: ${await res.text()}`).toBe(201);
    return (await res.json()) as { id: number };
  };
  const createInterface = async (host: string, name: string, siteId: number | null = null) => {
    const res = await page.request.post("/api/sites", {
      data: {
        name,
        type: 1,
        url: `https://${host}/${encodeURIComponent(name)}.php/provide/vod`,
        siteId,
      },
    });
    expect(res.status()).toBe(201);
    return (await res.json()) as { id: number };
  };

  const alpha = await createResourceSite("e2e-190-alpha.example.com", "e2e筛选影视甲站");
  const beta = await createResourceSite("e2e-190-beta.example.com", "e2e筛选资源乙站");
  await createInterface("e2e-190-alpha.example.com", "e2e甲站采集接口", alpha.id);
  await createInterface("e2e-190-beta.example.com", "e2e乙站采集接口", beta.id);
  await createInterface("e2e-190-orphan.example.com", "e2e无站点接口");

  await gotoSitesPage(page);
  const rowA = page.getByRole("row", { name: /e2e甲站采集接口/ });
  const rowB = page.getByRole("row", { name: /e2e乙站采集接口/ });
  const rowOrphan = page.getByRole("row", { name: /e2e无站点接口/ });
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();
  await expect(rowOrphan).toBeVisible();

  // 按所属站点名称子串筛选（关键词只出现在站点名中，不出现在接口名中）
  const filterTrigger = page.getByRole("button", { name: "筛选：所属站点" });
  await filterTrigger.click();
  const filterInput = page.getByRole("textbox", { name: "按所属站点名称筛选" });
  await filterInput.fill("影视甲");
  await page.keyboard.press("Escape");
  await expect(rowA).toBeVisible();
  await expect(rowB).toHaveCount(0);
  await expect(rowOrphan).toHaveCount(0);

  // 清空筛选后列表恢复
  await filterTrigger.click();
  await page.getByRole("button", { name: "清除筛选" }).click();
  await page.keyboard.press("Escape");
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();
  await expect(rowOrphan).toBeVisible();
});
