import { expect, test } from "@playwright/test";
import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";

/**
 * #187 站点默认接口与上下架联动规则：
 * 1. 未上架接口不能设为站点的默认接口（后端校验 + 前端禁用与原因）；
 * 2. 默认接口被删除则站点自动下架（单删 / 批删，解除关联不触发）；
 * 3. 默认接口下架时站点仍上架、不禁用站点添加，添加时取其他已上架接口中 id 最小的第一个。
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

test("#187 场景二：默认接口被删除后站点自动下架（单删警示 + 批删联动）", async ({ page }) => {
  const host = "e2e-default-del.example.com";
  const siteName = "e2e删除联动站";
  const site = await createResourceSite(page, host, siteName);
  const first = await createInterface(page, host, "e2e删除联动默认接口", site.id);
  const second = await createInterface(page, host, "e2e删除联动备用接口", site.id);
  const interfaceIds = [first.id, second.id];

  try {
    await setListingStatus(page, "/api/sites/batch/listing-status", interfaceIds, "listed");
    await setListingStatus(page, "/api/resource-sites/batch/listing-status", [site.id], "listed");
    await page.request.put(`/api/resource-sites/${site.id}`, {
      data: { defaultInterfaceId: first.id },
    });

    await page.goto("/");
    await clickNavLink(page, "影视站点");
    const row = page.getByRole("row", { name: new RegExp(siteName) });
    await expect(row).toBeVisible();
    await clickRowAction(page, row, "编辑");
    const drawer = page.getByTestId("resource-site-drawer");
    await expect(drawer).toBeVisible();

    const defaultItem = drawer.locator("li", { hasText: "e2e删除联动默认接口" });
    await expect(defaultItem.getByText("默认", { exact: true })).toBeVisible();
    await defaultItem.getByRole("button", { name: "删除接口 e2e删除联动默认接口" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText(
      `该接口是站点「${siteName}」的默认接口，删除后站点将自动下架`,
    );
    await confirm.getByRole("button", { name: "确定删除" }).click();
    await expect(page.getByText(`站点「${siteName}」已自动下架`)).toBeVisible();
    await expect(drawer.getByText("下架", { exact: true }).first()).toBeVisible();

    const after = (await (await page.request.get(`/api/resource-sites/${site.id}`)).json()) as {
      site: { listingStatus: string; defaultInterfaceId: number };
    };
    expect(after.site.listingStatus).toBe("unlisted");
    expect(after.site.defaultInterfaceId).toBe(second.id);

    // 批量删除默认接口同样触发自动下架
    const batchHost = "e2e-default-batch-del.example.com";
    const batchSiteName = "e2e批删联动站";
    const batchSite = await createResourceSite(page, batchHost, batchSiteName);
    const batchDefault = await createInterface(page, batchHost, "e2e批删默认接口", batchSite.id);
    try {
      await setListingStatus(page, "/api/sites/batch/listing-status", [batchDefault.id], "listed");
      await setListingStatus(
        page,
        "/api/resource-sites/batch/listing-status",
        [batchSite.id],
        "listed",
      );
      await page.request.put(`/api/resource-sites/${batchSite.id}`, {
        data: { defaultInterfaceId: batchDefault.id },
      });
      const batchDel = await page.request.post("/api/sites/batch/delete", {
        data: { ids: [batchDefault.id] },
      });
      expect(batchDel.status()).toBe(200);
      expect((await batchDel.json()) as unknown).toEqual({
        deleted: 1,
        missing: 0,
        delistedSites: [{ id: batchSite.id, name: batchSiteName }],
      });
      const batchAfter = (await (
        await page.request.get(`/api/resource-sites/${batchSite.id}`)
      ).json()) as { site: { listingStatus: string } };
      expect(batchAfter.site.listingStatus).toBe("unlisted");
    } finally {
      await page.request.delete(`/api/resource-sites/${batchSite.id}`).catch(() => {});
    }
  } finally {
    for (const id of interfaceIds) await page.request.delete(`/api/sites/${id}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${site.id}`).catch(() => {});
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

  try {
    await setListingStatus(page, "/api/sites/batch/listing-status", interfaceIds, "listed");
    await setListingStatus(page, "/api/resource-sites/batch/listing-status", [site.id], "listed");
    await page.request.put(`/api/resource-sites/${site.id}`, {
      data: { defaultInterfaceId: defaultApi.id },
    });
    // 下架默认接口：站点仍保持上架
    await setListingStatus(page, "/api/sites/batch/listing-status", [defaultApi.id], "unlisted");

    const afterDelist = (await (
      await page.request.get(`/api/resource-sites/${site.id}`)
    ).json()) as {
      site: { listingStatus: string };
    };
    expect(afterDelist.site.listingStatus).toBe("listed");

    await page.goto("/");
    await clickNavLink(page, "影视站点");
    const siteRow = page.getByRole("row", { name: new RegExp(siteName) });
    await expect(siteRow.getByText("上架", { exact: true })).toBeVisible();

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
    for (const id of interfaceIds) await page.request.delete(`/api/sites/${id}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${site.id}`).catch(() => {});
  }
});
