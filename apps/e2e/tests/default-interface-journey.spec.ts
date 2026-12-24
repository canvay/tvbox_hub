import { expect, test } from "@playwright/test";
import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";

/**
 * #187 站点默认接口与上下架联动规则（2026-12-24 更新口径）：
 * 1. 未上架接口不能设为站点的默认接口（后端校验 + 前端禁用与原因）；
 * 2. 删除默认接口（单条 / 批量）不自动下架站点，删除确认弹窗提示「该接口已绑定为站点「X」的默认接口」；
 * 3. 下架默认接口（单条 / 批量）不自动下架站点、不静默，下架确认弹窗提示已绑定站点默认；
 *    站点保持上架、不禁用站点添加，添加时取其他已上架接口中 id 最小的第一个。
 */

interface CreatedSite {
  id: number;
  host: string;
  listingStatus: string;
}

async function createResourceSite(
  page: import("@playwright/test").Page,
  host: string,
  name: string,
) {
  const res = await page.request.post("/api/resource-sites", { data: { host, name } });
  expect(res.status(), `创建站点失败: ${await res.text()}`).toBe(201);
  return (await res.json()) as CreatedSite;
}

async function createInterface(
  page: import("@playwright/test").Page,
  host: string,
  name: string,
  siteId: number | null,
) {
  const res = await page.request.post("/api/sites", {
    data: {
      name,
      type: 1,
      url: `https://${host}/${encodeURIComponent(name)}.php/provide/vod`,
      siteId,
    },
  });
  expect(res.status(), `创建接口失败: ${await res.text()}`).toBe(201);
  return (await res.json()) as { id: number; listingStatus: string };
}

async function setListingStatus(
  page: import("@playwright/test").Page,
  path: string,
  ids: number[],
  listingStatus: "listed" | "unlisted",
) {
  const res = await page.request.post(path, {
    data: { ids, listingStatus },
  });
  expect(res.status()).toBe(200);
}

test("#187 场景一：未上架接口不能设为站点的默认接口（后端校验 + 前端禁用与原因）", async ({
  page,
}) => {
  const host = "e2e-default-gate.example.com";
  const siteName = "e2e默认接口校验站";
  const site = await createResourceSite(page, host, siteName);
  const unlisted = await createInterface(page, host, "e2e未上架候选接口", site.id);
  const listed = await createInterface(page, host, "e2e已上架候选接口", site.id);
  const interfaceIds = [unlisted.id, listed.id];

  try {
    // 后端 API 校验：未上架接口不能设为默认接口
    const rejected = await page.request.put(`/api/resource-sites/${site.id}`, {
      data: { defaultInterfaceId: unlisted.id },
    });
    expect(rejected.status()).toBe(400);
    expect(((await rejected.json()) as { error: string }).error).toContain("未上架");

    await setListingStatus(page, "/api/sites/batch/listing-status", [listed.id], "listed");

    await page.goto("/");
    await clickNavLink(page, "影视站点");
    const row = page.getByRole("row", { name: new RegExp(siteName) });
    await expect(row).toBeVisible();
    await clickRowAction(page, row, "编辑");
    const drawer = page.getByTestId("resource-site-drawer");
    await expect(drawer).toBeVisible();

    const unlistedItem = drawer.locator("li", { hasText: "e2e未上架候选接口" });
    const listedItem = drawer.locator("li", { hasText: "e2e已上架候选接口" });
    await expect(unlistedItem.getByText("下架", { exact: true })).toBeVisible();
    await expect(listedItem.getByText("上架", { exact: true })).toBeVisible();
    await expect(unlistedItem.getByRole("button", { name: "设为默认" })).toBeDisabled();
    await expect(unlistedItem.getByText("未上架，不能设为默认")).toBeVisible();

    await listedItem.getByRole("button", { name: "设为默认" }).click();
    await expect(page.getByText("已设为默认接口")).toBeVisible();
    await expect(listedItem.getByText("默认", { exact: true })).toBeVisible();
    const detail = (await (await page.request.get(`/api/resource-sites/${site.id}`)).json()) as {
      site: { defaultInterfaceId: number };
    };
    expect(detail.site.defaultInterfaceId).toBe(listed.id);
  } finally {
    for (const id of interfaceIds) await page.request.delete(`/api/sites/${id}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${site.id}`).catch(() => {});
  }
});

test("#187 场景二：删除默认接口不自动下架且确认弹窗提示已绑定站点默认", async ({ page }) => {
  const host = "e2e-default-del.example.com";
  const siteName = "e2e删除联动站";
  const site = await createResourceSite(page, host, siteName);
  const first = await createInterface(page, host, "e2e删除联动默认接口", site.id);
  const second = await createInterface(page, host, "e2e删除联动备用接口", site.id);
  const interfaceIds = [first.id, second.id];
  const batchHost = "e2e-default-batch-del.example.com";
  const batchSiteName = "e2e批删联动站";
  const batchSite = await createResourceSite(page, batchHost, batchSiteName);
  const batchDefault = await createInterface(page, batchHost, "e2e批删默认接口", batchSite.id);
  const apiBatchHost = "e2e-default-api-batch-del.example.com";
  const apiBatchSiteName = "e2e接口批删联动站";
  const apiBatchSite = await createResourceSite(page, apiBatchHost, apiBatchSiteName);
  const apiBatchDefault = await createInterface(
    page,
    apiBatchHost,
    "e2e接口批删默认接口",
    apiBatchSite.id,
  );

  try {
    await setListingStatus(page, "/api/sites/batch/listing-status", interfaceIds, "listed");
    await setListingStatus(page, "/api/sites/batch/listing-status", [batchDefault.id], "listed");
    await setListingStatus(page, "/api/sites/batch/listing-status", [apiBatchDefault.id], "listed");
    for (const resource of [site, batchSite, apiBatchSite]) {
      await setListingStatus(
        page,
        "/api/resource-sites/batch/listing-status",
        [resource.id],
        "listed",
      );
    }
    await page.request.put(`/api/resource-sites/${site.id}`, {
      data: { defaultInterfaceId: first.id },
    });
    await page.request.put(`/api/resource-sites/${batchSite.id}`, {
      data: { defaultInterfaceId: batchDefault.id },
    });
    await page.request.put(`/api/resource-sites/${apiBatchSite.id}`, {
      data: { defaultInterfaceId: apiBatchDefault.id },
    });

    await page.goto("/");
    await clickNavLink(page, "影视站点");
    const row = page.getByRole("row", { name: new RegExp(siteName) });
    await expect(row).toBeVisible();
    await clickRowAction(page, row, "编辑");
    const drawer = page.getByTestId("resource-site-drawer");
    await expect(drawer).toBeVisible();

    // 单条删除：确认弹窗提示已绑定站点默认，不出现「站点将自动下架」
    const defaultItem = drawer.locator("li", { hasText: "e2e删除联动默认接口" });
    await expect(defaultItem.getByText("默认", { exact: true })).toBeVisible();
    await defaultItem.getByRole("button", { name: "删除接口 e2e删除联动默认接口" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText(`该接口已绑定为站点「${siteName}」的默认接口`);
    await expect(confirm).not.toContainText("站点将自动下架");
    await confirm.getByRole("button", { name: "确定删除" }).click();
    await expect(page.getByText("接口已删除", { exact: true })).toBeVisible();
    await expect(page.getByText("站点将自动下架")).toHaveCount(0);
    await expect(page.getByText("站点已自动下架")).toHaveCount(0);
    await expect(drawer.getByText("上架", { exact: true }).first()).toBeVisible();

    const after = (await (await page.request.get(`/api/resource-sites/${site.id}`)).json()) as {
      site: { listingStatus: string; defaultInterfaceId: number };
    };
    expect(after.site.listingStatus).toBe("listed");
    expect(after.site.defaultInterfaceId).toBe(second.id);

    await drawer.getByRole("button", { name: "取消" }).click();
    await expect(drawer).toBeHidden();

    // 批量删除：确认弹窗提示已绑定站点默认，成功 toast 中性，站点保持上架
    await clickNavLink(page, "影视接口");
    const batchRow = page.getByRole("row", { name: /e2e批删默认接口/ });
    await expect(batchRow).toBeVisible();
    await batchRow.getByRole("checkbox").check();
    await page
      .getByRole("toolbar", { name: /批量操作/ })
      .getByRole("button", { name: "批量删除" })
      .click();
    const batchConfirm = page.getByRole("alertdialog");
    await expect(batchConfirm).toContainText(`该接口已绑定为站点「${batchSiteName}」的默认接口`);
    await expect(batchConfirm).not.toContainText("站点将自动下架");
    await batchConfirm.getByRole("button", { name: "确定" }).click();
    await expect(page.getByText(/已删除 1 个接口/)).toBeVisible();
    const batchAfter = (await (
      await page.request.get(`/api/resource-sites/${batchSite.id}`)
    ).json()) as { site: { listingStatus: string } };
    expect(batchAfter.site.listingStatus).toBe("listed");

    // 批量删除响应携带受影响站点 defaultBoundSites，且不改变站点上架状态
    const batchDel = await page.request.post("/api/sites/batch/delete", {
      data: { ids: [apiBatchDefault.id] },
    });
    expect(batchDel.status()).toBe(200);
    expect((await batchDel.json()) as unknown).toEqual({
      deleted: 1,
      missing: 0,
      defaultBoundSites: [{ id: apiBatchSite.id, name: apiBatchSiteName }],
    });
    const apiBatchAfter = (await (
      await page.request.get(`/api/resource-sites/${apiBatchSite.id}`)
    ).json()) as { site: { listingStatus: string } };
    expect(apiBatchAfter.site.listingStatus).toBe("listed");
  } finally {
    for (const id of [...interfaceIds, batchDefault.id, apiBatchDefault.id]) {
      await page.request.delete(`/api/sites/${id}`).catch(() => {});
    }
    for (const resource of [site, batchSite, apiBatchSite]) {
      await page.request.delete(`/api/resource-sites/${resource.id}`).catch(() => {});
    }
  }
});

test("#187 场景三：默认接口下架后站点仍上架、添加站点不禁用并选中其他已上架接口中的第一个", async ({
  page,
}) => {
  const host = "e2e-default-fallback.example.com";
  const siteName = "e2e默认下架回退站";
  const site = await createResourceSite(page, host, siteName);
  const first = await createInterface(page, host, "e2e回退接口甲", site.id);
  const second = await createInterface(page, host, "e2e回退接口乙", site.id);
  const defaultApi = await createInterface(page, host, "e2e回退默认接口丙", site.id);
  const interfaceIds = [first.id, second.id, defaultApi.id];
  const slug = "e2e-default-fallback-profile";
  const batchHost = "e2e-default-batch-delist.example.com";
  const batchSiteName = "e2e批删下架联动站";
  const batchSite = await createResourceSite(page, batchHost, batchSiteName);
  const batchDefault = await createInterface(page, batchHost, "e2e批量下架默认接口", batchSite.id);

  try {
    await setListingStatus(page, "/api/sites/batch/listing-status", interfaceIds, "listed");
    await setListingStatus(page, "/api/sites/batch/listing-status", [batchDefault.id], "listed");
    await setListingStatus(page, "/api/resource-sites/batch/listing-status", [site.id], "listed");
    await setListingStatus(
      page,
      "/api/resource-sites/batch/listing-status",
      [batchSite.id],
      "listed",
    );
    await page.request.put(`/api/resource-sites/${site.id}`, {
      data: { defaultInterfaceId: defaultApi.id },
    });
    await page.request.put(`/api/resource-sites/${batchSite.id}`, {
      data: { defaultInterfaceId: batchDefault.id },
    });

    await page.goto("/");
    await clickNavLink(page, "影视接口");

    // 单条下架默认接口：确认弹窗提示已绑定站点默认，不得静默下架、不得写「站点将自动下架」
    const defaultRow = page.getByRole("row", { name: /e2e回退默认接口丙/ });
    await expect(defaultRow).toBeVisible();
    await clickRowAction(page, defaultRow, "下架");
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText(`该接口已绑定为站点「${siteName}」的默认接口`);
    await expect(confirm).not.toContainText("站点将自动下架");
    await confirm.getByRole("button", { name: "确定" }).click();
    await expect(page.getByText(/已下架 1 个接口/)).toBeVisible();

    // 批量下架默认接口：同样提示已绑定站点默认
    const batchRow = page.getByRole("row", { name: /e2e批量下架默认接口/ });
    await expect(batchRow).toBeVisible();
    await batchRow.getByRole("checkbox").check();
    await page
      .getByRole("toolbar", { name: /批量操作/ })
      .getByRole("button", { name: "批量下架" })
      .click();
    const batchConfirm = page.getByRole("alertdialog");
    await expect(batchConfirm).toContainText(`该接口已绑定为站点「${batchSiteName}」的默认接口`);
    await expect(batchConfirm).not.toContainText("站点将自动下架");
    await batchConfirm.getByRole("button", { name: "确定" }).click();
    await expect(page.getByText(/已下架 1 个接口/).last()).toBeVisible();

    const afterDelist = (await (
      await page.request.get(`/api/resource-sites/${site.id}`)
    ).json()) as {
      site: { listingStatus: string };
    };
    expect(afterDelist.site.listingStatus).toBe("listed");
    const batchAfter = (await (
      await page.request.get(`/api/resource-sites/${batchSite.id}`)
    ).json()) as {
      site: { listingStatus: string };
    };
    expect(batchAfter.site.listingStatus).toBe("listed");

    await clickNavLink(page, "影视站点");
    const siteRow = page.getByRole("row", { name: new RegExp(siteName) });
    await expect(siteRow.getByText("上架", { exact: true }).first()).toBeVisible();

    await clickNavLink(page, "配置接口");
    await page.getByRole("button", { name: "新建方案" }).click();
    const createDialog = page.getByRole("dialog");
    await createDialog.getByLabel("方案名称").fill("e2e默认回退方案");
    await createDialog.getByLabel(/slug/).fill(slug);
    await createDialog.getByRole("button", { name: "添加" }).click();
    await expect(page.getByText("方案详情：e2e默认回退方案")).toBeVisible();
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();
    await page.getByTestId("add-sites").click();
    const drawer = page.getByTestId("site-library-drawer");
    // 添加站点不被禁用，且没有「无已上架接口」原因徽标
    const libraryCheckbox = drawer.getByTestId(`site-library-item-${site.id}`);
    await expect(libraryCheckbox).toBeEnabled();
    await expect(drawer.locator("li", { hasText: siteName }).getByText("无已上架接口")).toHaveCount(
      0,
    );
    await libraryCheckbox.check();
    await drawer.getByTestId("site-add-confirm").click();
    await expect(drawer).toBeHidden();

    // 选中其他已上架接口中 id 最小（创建最早）的接口甲
    await expect(page.getByTestId(`site-row-${first.id}`)).toContainText("e2e回退接口甲");
    await expect(page.getByTestId(`site-row-${second.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`site-row-${defaultApi.id}`)).toHaveCount(0);

    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存")).toBeVisible();
    const cfg = (await (await page.request.get(`/api/config/p/${slug}.json`)).json()) as {
      sites: Array<{ api: string }>;
    };
    expect(cfg.sites).toHaveLength(1);
    expect(cfg.sites[0]!.api).toContain(encodeURIComponent("e2e回退接口甲"));
  } finally {
    await page.request.delete(`/api/profiles/${slug}`).catch(() => {});
    for (const id of [...interfaceIds, batchDefault.id]) {
      await page.request.delete(`/api/sites/${id}`).catch(() => {});
    }
    for (const resource of [site, batchSite]) {
      await page.request.delete(`/api/resource-sites/${resource.id}`).catch(() => {});
    }
  }
});
