import { expect, test, type Locator, type Page } from "@playwright/test";
import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";

/**
 * #193 编辑方案页表格搜索相关列与菜单隐藏列勾选直编：
 * 1. 编辑态两类列均为二态勾选框，点击区 ≥ 24px，列头带说明 tooltip；
 * 2. 未编辑过不写覆盖、保持默认值；编辑后写入显式是 / 否；
 * 3. 无「恢复继承」入口；只读态为文本。
 */
test.setTimeout(120_000);

type SwitchFlag = "searchable" | "quickSearch" | "hide";

const FLAG_LABELS: Record<SwitchFlag, string> = {
  searchable: "全局搜索",
  quickSearch: "快捷搜索",
  hide: "菜单隐藏",
};
const FLAG_DEFAULTS: Record<SwitchFlag, boolean> = {
  searchable: true,
  quickSearch: true,
  hide: false,
};

interface SiteOverride {
  siteId: number;
  searchable: number | null;
  quickSearch: number | null;
  hide: number | null;
}

async function postJson<T>(page: Page, path: string, data: Record<string, unknown>): Promise<T> {
  const res = await page.request.post(path, { data });
  expect(res.status(), `${path}: ${await res.text()}`).toBe(201);
  return (await res.json()) as T;
}

async function setListingStatus(page: Page, ids: number[]) {
  const res = await page.request.post("/api/sites/batch/listing-status", {
    data: { ids, listingStatus: "listed" },
  });
  expect(res.status()).toBe(200);
}

/** 按所在表格的列头名称定位单元格，避免依赖列顺序或同名其他表格 */
async function cellByHeader(row: Locator, headerName: string): Promise<Locator> {
  const index = await row.evaluate((tr, name) => {
    const table = tr.closest("table");
    const headers = Array.from(table?.querySelectorAll("thead th") ?? []);
    return headers.findIndex((header) => header.textContent?.trim() === name);
  }, headerName);
  expect(index, `找不到列头 ${headerName}`).toBeGreaterThanOrEqual(0);
  return row.locator("td").nth(index);
}

async function expectReadonlyCell(row: Locator, flag: SwitchFlag, checked: boolean) {
  const cell = await cellByHeader(row, FLAG_LABELS[flag]);
  await expect(cell).toHaveText(checked ? "是" : "否");
  await expect(cell.getByRole("checkbox")).toHaveCount(0);
}

async function expectEditCheckbox(row: Locator, flag: SwitchFlag, checked: boolean) {
  const cell = await cellByHeader(row, FLAG_LABELS[flag]);
  const checkbox = cell.getByRole("checkbox");
  await expect(checkbox).toHaveCount(1);
  await expect(checkbox).toHaveAttribute("data-state", checked ? "checked" : "unchecked");
  // 二态勾选框不出现半选
  await expect(checkbox).not.toHaveAttribute("data-state", "indeterminate");
  const hit = cell.locator("[data-testid^='site-switch-hit-']");
  const box = await hit.boundingBox();
  expect(box, `${flag} 点击区`).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(24);
  expect(box!.height).toBeGreaterThanOrEqual(24);
}

test("#193 二态勾选直编：未编辑不写覆盖、编辑写显式是否、无恢复继承、只读文本、点击区 ≥ 24px", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const profileSlug = "e2e193-switch-edit";
  const profileName = "e2e193勾选直编方案";
  const nameA = "e2e193甲接口";
  const nameB = "e2e193乙接口";
  const siteNameA = "e2e193甲站点";
  const siteNameB = "e2e193乙站点";
  const siteIds: number[] = [];
  const resourceSiteIds: number[] = [];

  const mkResourceSite = async (host: string, name: string) => {
    const item = await postJson<{ id: number }>(page, "/api/resource-sites", { host, name });
    resourceSiteIds.push(item.id);
    return item.id;
  };
  const mkSite = async (name: string, host: string, siteId: number) => {
    const item = await postJson<{ id: number }>(page, "/api/sites", {
      name,
      type: 1,
      url: `https://${host}/api.php/provide/vod`,
      siteId,
    });
    siteIds.push(item.id);
    return item.id;
  };

  const resourceA = await mkResourceSite("e2e193-a.example.com", siteNameA);
  const resourceB = await mkResourceSite("e2e193-b.example.com", siteNameB);
  const siteA = await mkSite(nameA, "e2e193-a.example.com", resourceA);
  const siteB = await mkSite(nameB, "e2e193-b.example.com", resourceB);
  await setListingStatus(page, siteIds);

  try {
    await postJson<{ id: number }>(page, "/api/profiles", {
      name: profileName,
      slug: profileSlug,
    });
    const putMembers = await page.request.put(`/api/profiles/${profileSlug}/members`, {
      data: { siteIds, parseIds: [], liveMembers: [] },
    });
    expect(putMembers.status(), await putMembers.text()).toBe(200);

    await clickNavLink(page, "配置接口");
    await page.getByText(profileName, { exact: true }).click();
    await expect(page.getByText(`方案详情：${profileName}`)).toBeVisible();

    const viewRowA = page.getByRole("row").filter({ hasText: nameA });
    const viewRowB = page.getByRole("row").filter({ hasText: nameB });
    const editRowA = page.getByTestId(`site-row-${siteA}`);
    const editRowB = page.getByTestId(`site-row-${siteB}`);

    // 只读态：三列显示文本（默认值），没有勾选框
    for (const flag of Object.keys(FLAG_LABELS) as SwitchFlag[]) {
      await expectReadonlyCell(viewRowA, flag, FLAG_DEFAULTS[flag]);
      await expectReadonlyCell(viewRowB, flag, FLAG_DEFAULTS[flag]);
    }

    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();

    // 编辑态默认勾选值按继承默认解析；点击区 ≥ 24px
    for (const flag of Object.keys(FLAG_LABELS) as SwitchFlag[]) {
      await expectEditCheckbox(editRowA, flag, FLAG_DEFAULTS[flag]);
      await expectEditCheckbox(editRowB, flag, FLAG_DEFAULTS[flag]);
    }

    // 列头带说明 tooltip
    for (const label of Object.values(FLAG_LABELS)) {
      await page.getByRole("columnheader", { name: label, exact: true }).hover();
      await expect(page.getByRole("tooltip")).toContainText("默认");
    }

    // 无「恢复继承」入口：行操作「站点设置」弹窗中不再提供这三列的继承默认下拉
    await expect(page.getByText("恢复继承")).toHaveCount(0);
    await clickRowAction(page, editRowA, "站点设置");
    const overrideDialog = page.getByRole("dialog");
    await expect(overrideDialog.getByText("参与全局搜索")).toHaveCount(0);
    await expect(overrideDialog.getByText("支持快速搜索")).toHaveCount(0);
    await expect(overrideDialog.getByText("多站点列表中隐藏")).toHaveCount(0);
    await expect(overrideDialog.getByText("恢复继承")).toHaveCount(0);
    await overrideDialog.getByRole("button", { name: "取消" }).click();

    // 仅编辑 rowA 三列：点击 24px 点击区边角（非勾选框本身）只需一次点击即切换
    const cellA = await cellByHeader(editRowA, FLAG_LABELS.searchable);
    await cellA.locator(`[data-testid='site-switch-hit-searchable-${siteA}']`).click({
      position: { x: 2, y: 2 },
    });
    await expectEditCheckbox(editRowA, "searchable", false);
    await (await cellByHeader(editRowA, FLAG_LABELS.quickSearch)).getByRole("checkbox").click();
    await expectEditCheckbox(editRowA, "quickSearch", false);
    await (await cellByHeader(editRowA, FLAG_LABELS.hide)).getByRole("checkbox").click();
    await expectEditCheckbox(editRowA, "hide", true);

    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存")).toBeVisible();

    // 未编辑过的 rowB 不写覆盖；已编辑的 rowA 写显式 0/0/1
    const membersRes = await page.request.get(`/api/profiles/${profileSlug}/members`);
    expect(membersRes.status()).toBe(200);
    const membersBody = (await membersRes.json()) as { siteOverrides: SiteOverride[] };
    expect(membersBody.siteOverrides.find((o) => o.siteId === siteB)).toBeUndefined();
    const overrideA = membersBody.siteOverrides.find((o) => o.siteId === siteA);
    expect(overrideA).toMatchObject({ searchable: 0, quickSearch: 0, hide: 1 });

    const cfg = (await (await page.request.get(`/api/config/p/${profileSlug}.json`)).json()) as {
      sites: Array<{ name: string; searchable: number; quickSearch: number; hide: number }>;
    };
    expect(cfg.sites.find((s) => s.name === siteNameA)).toMatchObject({
      searchable: 0,
      quickSearch: 0,
      hide: 1,
    });
    const outputB = cfg.sites.find((s) => s.name === siteNameB);
    expect(outputB).toMatchObject({ searchable: 1, quickSearch: 1 });
    // hide 默认 0 且未写覆盖，输出保持缺省
    expect(outputB?.hide).toBeUndefined();

    // 再编辑一次：把 rowA 的全局搜索改回「是」应写显式 1（而非删掉覆盖），rowB 的菜单隐藏改为「是」
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();
    await expectEditCheckbox(editRowA, "searchable", false);
    await (await cellByHeader(editRowA, FLAG_LABELS.searchable)).getByRole("checkbox").click();
    await expectEditCheckbox(editRowA, "searchable", true);
    await (await cellByHeader(editRowB, FLAG_LABELS.hide)).getByRole("checkbox").click();
    await expectEditCheckbox(editRowB, "hide", true);
    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存").last()).toBeVisible();

    const membersRes2 = await page.request.get(`/api/profiles/${profileSlug}/members`);
    const membersBody2 = (await membersRes2.json()) as { siteOverrides: SiteOverride[] };
    expect(membersBody2.siteOverrides.find((o) => o.siteId === siteA)).toMatchObject({
      searchable: 1,
      quickSearch: 0,
      hide: 1,
    });
    expect(membersBody2.siteOverrides.find((o) => o.siteId === siteB)).toMatchObject({
      searchable: null,
      quickSearch: null,
      hide: 1,
    });

    // 只读态：显示生效值文本，无勾选框
    await expectReadonlyCell(viewRowA, "searchable", true);
    await expectReadonlyCell(viewRowA, "quickSearch", false);
    await expectReadonlyCell(viewRowA, "hide", true);
    await expectReadonlyCell(viewRowB, "searchable", true);
    await expectReadonlyCell(viewRowB, "quickSearch", true);
    await expectReadonlyCell(viewRowB, "hide", true);
  } finally {
    await page.request.delete(`/api/profiles/${profileSlug}`).catch(() => {});
    for (const id of siteIds) await page.request.delete(`/api/sites/${id}`).catch(() => {});
    for (const id of resourceSiteIds) {
      await page.request.delete(`/api/resource-sites/${id}`).catch(() => {});
    }
  }
});
