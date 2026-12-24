import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";
import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * #213 单页命名、列调整与概览配色
 * 六条口径：① 外部配置源文案（仅前端）② 次级列改名 ③ 外部直播源格式/地址列
 * ④ 影视接口地址与所属站点列 ⑤ 爬虫包 md5 默认隐藏 ⑥ 概览图表蓝青色系（明暗主题）
 */

const PREFIX = "e2e213";

/** 当前页面主表格可见表头文案（按顺序） */
async function headers(page: Page): Promise<string[]> {
  return page.getByRole("columnheader").allInnerTexts();
}

async function headerIndex(page: Page, name: string): Promise<number> {
  return page.getByRole("columnheader", { name, exact: true }).evaluate((el) => {
    const cells = Array.from(el.closest("tr")?.children ?? []);
    return cells.indexOf(el);
  });
}

async function openViewMenu(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "视图" }).click();
  return page.getByRole("menu");
}

async function closeMenu(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
});

test("① 外部数据源页改名「外部配置源」：仅前端文案，路由与后端实体不变，不动外部直播源", async ({
  page,
}) => {
  const created = await page.request.post("/api/external-configs", {
    data: { name: `${PREFIX}配置源`, url: "http://localhost:3198/config.json" },
  });
  expect(created.status()).toBe(201);
  const id = ((await created.json()) as { id: number }).id;
  let createdId: number | undefined;

  try {
    // 后端实体名与路由不变
    const list = (await (await page.request.get("/api/external-configs")).json()) as {
      items: Array<{ id: number; name: string }>;
    };
    expect(list.items.some((c) => c.id === id)).toBe(true);

    // 侧栏：新名称可见，旧名称不再作为菜单项；外部直播源不动
    const externalGroup = page.getByRole("button", { name: "外部源", exact: true });
    if ((await externalGroup.getAttribute("data-state")) === "closed") {
      await externalGroup.click();
    }
    await expect(page.getByRole("link", { name: "外部配置源", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "配置源", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "直播源", exact: true })).toBeVisible();

    // 概览文案
    const overview = page.locator("main");
    await expect(overview.getByText("外部配置源数量")).toBeVisible();
    await expect(overview.getByText("外部直播源数量")).toBeVisible();
    await expect(overview.getByText(/外部数据源/)).toHaveCount(0);

    // 列表页标题、空态、Toast 与弹窗
    await clickNavLink(page, "外部配置源");
    await expect(page).toHaveURL(/#\/external$/);
    await expect(page.getByRole("heading", { name: "外部配置源", exact: true })).toBeVisible();
    await expect(page.getByText(/外部数据源/)).toHaveCount(0);

    const row = page.getByRole("row", { name: new RegExp(`${PREFIX}配置源`) });
    await expect(row).toBeVisible();

    await page.getByRole("button", { name: "添加" }).click();
    await expect(
      page.getByRole("dialog").getByRole("heading", { name: "新增外部配置源" }),
    ).toBeVisible();
    await page.getByRole("dialog").getByLabel("名称", { exact: true }).fill(`${PREFIX}新配置源`);
    await page
      .getByRole("dialog")
      .getByLabel("配置地址", { exact: true })
      .fill("http://localhost:3198/config.json");
    await page.getByRole("dialog").getByRole("button", { name: "确定" }).click();
    await expect(page.getByText("外部配置源已添加")).toBeVisible({ timeout: 10_000 });
    createdId = (
      (await (await page.request.get("/api/external-configs")).json()) as {
        items: Array<{ id: number; name: string }>;
      }
    ).items.find((c) => c.name === `${PREFIX}新配置源`)?.id;
    expect(createdId).toBeTruthy();

    await clickRowAction(page, row, "编辑");
    await expect(
      page.getByRole("dialog").getByRole("heading", { name: "编辑外部配置源" }),
    ).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

    // 详情页标题与提示文案，路由仍为 #/external/:id
    await clickRowAction(page, row, "查看");
    await expect(page).toHaveURL(new RegExp(`/#/external/${id}$`));
    await expect(
      page.getByRole("heading", { name: `外部配置源详情 · ${PREFIX}配置源` }),
    ).toBeVisible();
    await expect(page.getByText(/外部数据源/)).toHaveCount(0);

    await page.goto("/#/external/999999");
    await expect(page.getByRole("heading", { name: "外部配置源详情" })).toBeVisible();
    await expect(page.getByText("外部配置源不存在")).toBeVisible();

    // 来源下拉中的前端分组文案
    await clickNavLink(page, "影视接口");
    await page.getByRole("button", { name: "添加" }).click();
    await page.getByRole("dialog").getByRole("combobox", { name: "来源" }).click();
    await expect(
      page.locator('[data-slot="select-label"]', { hasText: "外部配置源" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

    // 外部直播源页保持原名
    await clickNavLink(page, "直播源");
    await expect(page.getByRole("heading", { name: "外部直播源", exact: true })).toBeVisible();
  } finally {
    await page.request.delete(`/api/external-configs/${id}`).catch(() => {});
    if (createdId) await page.request.delete(`/api/external-configs/${createdId}`).catch(() => {});
  }
});

test("② 表头改名：频道分组页「频道」、直播频道页「所属分组」，表头与视图菜单同步", async ({
  page,
}) => {
  await clickNavLink(page, "频道分组");
  await expect(page.getByRole("columnheader", { name: "名称", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "频道", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "频道名", exact: true })).toHaveCount(0);
  let menu = await openViewMenu(page);
  await expect(menu.getByRole("menuitemcheckbox", { name: "频道", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitemcheckbox", { name: "频道名", exact: true })).toHaveCount(0);
  await closeMenu(page);

  await clickNavLink(page, "直播频道");
  await expect(page.getByRole("columnheader", { name: "名称", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "所属分组", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "频道分组", exact: true })).toHaveCount(0);
  menu = await openViewMenu(page);
  await expect(menu.getByRole("menuitemcheckbox", { name: "所属分组", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitemcheckbox", { name: "频道分组", exact: true })).toHaveCount(
    0,
  );
  await closeMenu(page);
});

test("③ 外部直播源页：格式未识别显示 ASCII `-`（无 tooltip），地址列紧邻格式列右侧", async ({
  page,
}) => {
  const res = await page.request.post("/api/external-live-sources", {
    data: { name: `${PREFIX}格式直播源`, url: "http://127.0.0.1:1/unknown-213.txt" },
  });
  expect(res.status()).toBe(201);
  const id = ((await res.json()) as { id: number }).id;

  try {
    await clickNavLink(page, "直播源");
    const names = await headers(page);
    const formatIdx = names.indexOf("格式");
    const addressIdx = names.indexOf("地址");
    expect(formatIdx).toBeGreaterThanOrEqual(0);
    expect(addressIdx).toBe(formatIdx + 1);

    const row = page.getByRole("row", { name: new RegExp(`${PREFIX}格式直播源`) });
    await expect(row).toBeVisible();
    const formatCell = row.getByRole("cell").nth(formatIdx);
    await expect(formatCell.getByText("-", { exact: true })).toHaveClass(/text-muted-foreground/);
    await expect(formatCell.getByText("-", { exact: true })).not.toHaveAttribute("title", /.+/);
    await expect(formatCell).not.toContainText("未识别");
  } finally {
    await page.request.delete(`/api/external-live-sources/${id}`).catch(() => {});
  }
});

test("④ 影视接口页：地址列加宽不被挤占、所属站点默认隐藏且 ≤180px、保留按所属站点筛选", async ({
  page,
}) => {
  const resourceRes = await page.request.post("/api/resource-sites", {
    data: { host: "e2e213-owner.example.com", name: `${PREFIX}筛选站点` },
  });
  expect(resourceRes.status()).toBe(201);
  const resourceId = ((await resourceRes.json()) as { id: number }).id;
  const site1Res = await page.request.post("/api/sites", {
    data: {
      name: `${PREFIX}归属接口`,
      type: 1,
      url: "https://e2e213-owner.example.com/provide/vod/api.php?channel=movie&extra=long",
      siteId: resourceId,
    },
  });
  expect(site1Res.status()).toBe(201);
  const site1Id = ((await site1Res.json()) as { id: number }).id;
  const site2Res = await page.request.post("/api/sites", {
    data: {
      name: `${PREFIX}无归属接口`,
      type: 1,
      url: "https://e2e213-orphan.example.com/other/api.php",
    },
  });
  expect(site2Res.status()).toBe(201);
  const site2Id = ((await site2Res.json()) as { id: number }).id;

  try {
    await clickNavLink(page, "影视接口");
    await expect(page.getByRole("columnheader", { name: "所属站点", exact: true })).toHaveCount(0);
    const addressHeader = page.getByRole("columnheader", { name: "地址", exact: true });
    await expect(addressHeader).toHaveClass(/max-w-0/);

    const row = page.getByRole("row", { name: new RegExp(`${PREFIX}归属接口`) });
    await expect(row).toBeVisible();
    const addressCell = row.getByRole("cell").nth(await headerIndex(page, "地址"));
    const addressBox = await addressCell.boundingBox();
    const nameBox = await row
      .getByRole("cell")
      .nth(await headerIndex(page, "名称"))
      .boundingBox();
    expect(addressBox?.width ?? 0).toBeGreaterThanOrEqual(240);
    expect(addressBox!.width).toBeGreaterThan(nameBox!.width);
    await expect(addressCell).toContainText("api.php");

    // 视图菜单可开启「所属站点」，宽度 ≤180px
    let menu = await openViewMenu(page);
    const ownerItem = menu.getByRole("menuitemcheckbox", { name: "所属站点", exact: true });
    await expect(ownerItem).toBeVisible();
    await expect(ownerItem).toHaveAttribute("data-state", "unchecked");
    await ownerItem.click();
    await closeMenu(page);
    const ownerHeader = page.getByRole("columnheader", { name: "所属站点", exact: true });
    await expect(ownerHeader).toBeVisible();
    const ownerWidth = (await ownerHeader.boundingBox())?.width ?? 999;
    expect(ownerWidth).toBeLessThanOrEqual(181);
    menu = await openViewMenu(page);
    await menu.getByRole("menuitemcheckbox", { name: "所属站点", exact: true }).click();
    await closeMenu(page);

    // #190 按所属站点筛选仍可用（即使列默认隐藏）
    const filterTrigger = page.getByRole("button", { name: "筛选：所属站点", exact: true });
    await filterTrigger.click();
    await page.getByRole("textbox", { name: "按所属站点名称筛选" }).fill(`${PREFIX}筛选站点`);
    await page.keyboard.press("Escape");
    await expect(row).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(`${PREFIX}无归属接口`) })).toHaveCount(0);
    await filterTrigger.click();
    await page.getByRole("button", { name: "清除筛选" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("row", { name: new RegExp(`${PREFIX}无归属接口`) })).toBeVisible();
  } finally {
    await page.request.delete(`/api/sites/${site1Id}`).catch(() => {});
    await page.request.delete(`/api/sites/${site2Id}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${resourceId}`).catch(() => {});
  }
});

test("⑤ 爬虫包页：md5 列默认隐藏，可从视图菜单开启", async ({ page }) => {
  const md5 = "0123456789abcdef0123456789abcdef";
  const res = await page.request.post("/api/settings-pools/spider-jars", {
    data: {
      name: `${PREFIX}爬虫包`,
      url: "https://e2e213.example.com/spider.jar",
      md5,
    },
  });
  expect(res.status()).toBe(201);
  const id = ((await res.json()) as { id: number }).id;

  try {
    await clickNavLink(page, "爬虫包");
    await expect(page.getByRole("columnheader", { name: "md5", exact: true })).toHaveCount(0);
    const row = page.getByRole("row", { name: new RegExp(`${PREFIX}爬虫包`) });
    await expect(row).toBeVisible();
    await expect(row).not.toContainText(md5);

    const menu = await openViewMenu(page);
    const md5Item = menu.getByRole("menuitemcheckbox", { name: "md5", exact: true });
    await expect(md5Item).toBeVisible();
    await expect(md5Item).toHaveAttribute("data-state", "unchecked");
    await md5Item.click();
    await closeMenu(page);
    await expect(page.getByRole("columnheader", { name: "md5", exact: true })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(`${PREFIX}爬虫包`) })).toContainText(md5);
  } finally {
    await page.request.delete(`/api/settings-pools/spider-jars/${id}`).catch(() => {});
  }
});

/** 断言图表柱形填充为蓝/青色系（非红橙），且取自主题 token --chart-1 */
async function expectBlueCyanChartFill(page: Page) {
  const bar = page.locator(".recharts-bar-rectangle path").first();
  await expect(bar).toBeVisible();
  const { fill, token } = await bar.evaluate((el) => ({
    fill: getComputedStyle(el).fill,
    token: getComputedStyle(document.documentElement).getPropertyValue("--chart-1").trim(),
  }));
  // 与主题 token 一致，不在组件里硬编码色值
  expect(fill.replace(/\s+/g, " ")).toBe(token.replace(/\s+/g, " "));

  const oklch = fill.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
  if (oklch) {
    const hue = Number(oklch[3]);
    expect(hue, `图表颜色不能是红橙系：${fill}`).toBeGreaterThanOrEqual(180);
    expect(hue, `图表颜色不能是红橙系：${fill}`).toBeLessThanOrEqual(270);
    return;
  }
  const rgb = fill.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  expect(rgb, `无法解析图表颜色：${fill}`).not.toBeNull();
  const [r, g, b] = [Number(rgb![1]), Number(rgb![2]), Number(rgb![3])];
  expect(b, `图表颜色不能是红橙系：${fill}`).toBeGreaterThan(r + 30);
  expect(g, `图表颜色应为蓝/青系：${fill}`).toBeGreaterThan(r);
}

test("⑥ 概览页图表配色：浅色与深色主题均为蓝/青色系 token，非红橙", async ({ page }) => {
  const siteRes = await page.request.post("/api/sites", {
    data: { name: `${PREFIX}图表接口`, type: 1, url: "https://e2e213.example.com/chart-api.php" },
  });
  expect(siteRes.status()).toBe(201);
  const siteId = ((await siteRes.json()) as { id: number }).id;
  await page.reload();

  try {
    await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await expectBlueCyanChartFill(page);

    await page.getByRole("button", { name: "切换主题" }).click();
    await page.getByRole("menuitem", { name: "深色" }).click();
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expectBlueCyanChartFill(page);

    await page.getByRole("button", { name: "切换主题" }).click();
    await page.getByRole("menuitem", { name: "浅色" }).click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await expectBlueCyanChartFill(page);
  } finally {
    await page.request.delete(`/api/sites/${siteId}`).catch(() => {});
  }
});
