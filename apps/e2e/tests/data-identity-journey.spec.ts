import { clickNavLink } from "./nav";
import { test, expect, type Page } from "@playwright/test";
import { clickRowAction } from "./row-actions";

/**
 * 数据身份旅程（#184）：每条数据可查到来源、添加时间与更新时间。
 * - 手动新建的条目来源显示「手动添加」；
 * - 来源可在编辑表单里修改（改成从某个外部数据源导入）；
 * - 清空来源的条目显示「—」，不带悬停提示，不显示成手动添加；
 * - 站点、频道分组、直播频道、外部直播源的列表都带来源与时间。
 */

const SOURCE_LABEL = "导入 · e2e来源配置";

/** 列表「时间」列：上添加、下更新，完整时间放在 tooltip */
async function expectTimeCell(page: Page, row: ReturnType<Page["getByRole"]>) {
  const created = row.getByText(/^添加 \d{2}-\d{2} \d{2}:\d{2}$/);
  const updated = row.getByText(/^更新 \d{2}-\d{2} \d{2}:\d{2}$/);
  await expect(created).toBeVisible();
  await expect(updated).toBeVisible();
  // 完整时间在两行外层的容器上
  const tooltip = await created.locator("xpath=..").getAttribute("title");
  expect(tooltip).toContain("添加：");
  expect(tooltip).toContain("更新：");
}

test("影视接口：显示来源与时间，编辑可修改来源，清空后显示「—」且无悬停提示", async ({ page }) => {
  // 一个外部数据源作为可选择的导入来源
  const configRes = await page.request.post("/api/external-configs", {
    data: {
      name: "e2e来源配置",
      url: "https://e2e.example.com/source.json",
      text: JSON.stringify({ sites: [] }),
    },
  });
  expect(configRes.status()).toBe(201);
  const configId = ((await configRes.json()) as { id: number }).id;

  // 手动新建的站点接口
  const siteRes = await page.request.post("/api/sites", {
    data: { name: "e2e来源接口", type: 1, url: "https://e2e.example.com/source/api.php" },
  });
  expect(siteRes.status()).toBe(201);
  const site = (await siteRes.json()) as {
    id: number;
    source: { kind: string } | null;
    listingStatus: string;
  };
  // 新建记为手动添加，默认下架
  expect(site.source?.kind).toBe("manual");
  expect(site.listingStatus).toBe("unlisted");

  await page.goto("/");
  await clickNavLink(page, "影视接口");
  const row = page.getByRole("row", { name: /e2e来源接口/ });
  await expect(row.getByText("手动添加", { exact: true })).toBeVisible();
  await expectTimeCell(page, row);

  // 编辑表单里把来源改成「导入 · e2e来源配置」
  await clickRowAction(page, row, "编辑");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "来源" })).toBeVisible();
  await dialog.getByRole("combobox", { name: "来源" }).click();
  await page.getByRole("option", { name: SOURCE_LABEL, exact: true }).click();
  await dialog.getByRole("button", { name: "确定" }).click();
  await expect(row.getByText(SOURCE_LABEL, { exact: true })).toBeVisible();

  const afterEdit = (await (await page.request.get("/api/sites")).json()) as {
    items: Array<{ id: number; source: { kind: string; ref: string; name: string } | null }>;
  };
  expect(afterEdit.items.find((item) => item.id === site.id)?.source).toEqual({
    kind: "import",
    ref: `external-config:${configId}`,
    name: "e2e来源配置",
  });

  // 清空来源：列表显示「—」，没有悬停提示
  const clearRes = await page.request.put(`/api/sites/${site.id}`, { data: { source: null } });
  expect(clearRes.status()).toBe(200);
  await page.goto("/");
  await clickNavLink(page, "影视接口");
  const clearedRow = page.getByRole("row", { name: /e2e来源接口/ });
  const dash = clearedRow.getByText("—", { exact: true });
  await expect(dash).toBeVisible();
  // 「—」本身不带 title；所在单元格也不带
  await expect(dash).not.toHaveAttribute("title");
  await expect(dash.locator("xpath=..")).not.toHaveAttribute("title");
  await expect(clearedRow.getByText("手动添加", { exact: true })).toHaveCount(0);
});

test("站点、频道分组、直播频道、外部直播源的列表都显示来源与时间", async ({ page }) => {
  const create = async (path: string, data: unknown) => {
    const res = await page.request.post(path, { data });
    expect(res.status(), `${path}`).toBe(201);
  };
  await create("/api/resource-sites", { host: "e2e-identity.example.com", name: "e2e来源站点" });
  await create("/api/lives", { name: "e2e来源分组" });
  await create("/api/lives/channels", {
    name: "e2e来源频道",
    urls: ["http://e2e-identity.example.com/live.m3u8"],
  });
  await create("/api/external-live-sources", {
    name: "e2e来源直播源",
    url: "https://e2e-identity.example.com/live.txt",
  });

  for (const [nav, rowName] of [
    ["影视站点", "e2e来源站点"],
    ["频道分组", "e2e来源分组"],
    ["直播频道", "e2e来源频道"],
    ["直播源", "e2e来源直播源"],
  ] as const) {
    await page.goto("/");
    await clickNavLink(page, nav);
    const row = page.getByRole("row", { name: new RegExp(rowName) });
    await expect(row).toBeVisible();
    await expect(row.getByText("手动添加", { exact: true })).toBeVisible();
    await expectTimeCell(page, row);
    await expect(page.getByRole("columnheader", { name: "来源" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "时间" })).toBeVisible();
  }
});
