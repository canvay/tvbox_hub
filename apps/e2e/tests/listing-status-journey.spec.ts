import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";
import { expect, test, type Page } from "@playwright/test";

/**
 * #186 上架 / 下架旅程：
 * - 站点 / 站点接口 / 频道 / 频道组四类列表均有「上架状态」列、按状态筛选、单条切换与批量上架 / 下架；
 * - 下架反馈明确不影响已配置输出，不写「将从配置移除」，提供撤销；
 * - 外部直播源、解析器、Jar 包、直播订阅、flags、壁纸不设上架状态。
 */

interface ListingCase {
  nav: string;
  createPath: string;
  createBody: (slug: string, name: string) => Record<string, unknown>;
  listPath: string;
  deletePath: (id: number) => string;
  entityName: string;
}

const CASES: ListingCase[] = [
  {
    nav: "影视站点",
    createPath: "/api/resource-sites",
    createBody: (slug, name) => ({ host: `${slug}.example.com`, name }),
    listPath: "/api/resource-sites",
    deletePath: (id) => `/api/resource-sites/${id}`,
    entityName: "站点",
  },
  {
    nav: "影视接口",
    createPath: "/api/sites",
    createBody: (slug, name) => ({ name, type: 1, url: `https://${slug}.example.com/api.php` }),
    listPath: "/api/sites",
    deletePath: (id) => `/api/sites/${id}`,
    entityName: "接口",
  },
  {
    nav: "频道分组",
    createPath: "/api/lives",
    createBody: (_slug, name) => ({ name }),
    listPath: "/api/lives",
    deletePath: (id) => `/api/lives/${id}`,
    entityName: "分组",
  },
  {
    nav: "直播频道",
    createPath: "/api/lives/channels",
    createBody: (slug, name) => ({
      name,
      urls: [`https://${slug}.example.com/live.m3u8`],
    }),
    listPath: "/api/lives/channels",
    deletePath: (id) => `/api/lives/channels/${id}`,
    entityName: "频道",
  },
];

async function pickFacet(page: Page, title: string, option: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) !== "open") await trigger.click();
  await page.getByRole("option", { name: option, exact: true }).click();
  if ((await trigger.getAttribute("data-state")) === "open") await trigger.click();
}

for (const item of CASES) {
  test(`${item.nav}：上架状态列、状态筛选、单条切换与批量上架/下架`, async ({ page }) => {
    const slugA = `e2e-listing-a-${item.nav.replace(/[^\w-]/g, "")}`;
    const slugB = `e2e-listing-b-${item.nav.replace(/[^\w-]/g, "")}`;
    const nameA = `e2e上下架A-${item.nav}`;
    const nameB = `e2e上下架B-${item.nav}`;
    const create = async (slug: string, name: string) => {
      const res = await page.request.post(item.createPath, { data: item.createBody(slug, name) });
      expect(res.status(), `${item.createPath}: ${await res.text()}`).toBe(201);
      return (await res.json()) as { id: number; listingStatus: string };
    };
    const a = await create(slugA, nameA);
    const b = await create(slugB, nameB);
    expect(a.listingStatus).toBe("unlisted");
    expect(b.listingStatus).toBe("unlisted");

    try {
      await page.goto("/");
      await clickNavLink(page, item.nav);
      const rowA = page.getByRole("row", { name: new RegExp(nameA) });
      const rowB = page.getByRole("row", { name: new RegExp(nameB) });
      await expect(rowA).toBeVisible();
      await expect(rowB).toBeVisible();
      await expect(page.getByRole("columnheader", { name: "上架状态", exact: true })).toBeVisible();
      await expect(rowA.getByText("下架", { exact: true })).toBeVisible();

      // 批量上架
      await rowA.getByRole("checkbox").check();
      await rowB.getByRole("checkbox").check();
      const toolbar = page.getByRole("toolbar", { name: /批量操作/ });
      await toolbar.getByRole("button", { name: "批量上架" }).click();
      await expect(page.getByText(`已上架 2 个${item.entityName}`)).toBeVisible();
      await expect(rowA.getByText("上架", { exact: true })).toBeVisible();
      await expect(rowB.getByText("上架", { exact: true })).toBeVisible();

      const listedRes = await page.request.get(`${item.listPath}?listingStatus=listed`);
      expect(listedRes.status()).toBe(200);
      const listedIds = ((await listedRes.json()) as { items: Array<{ id: number }> }).items.map(
        (i) => i.id,
      );
      expect(listedIds).toContain(a.id);
      expect(listedIds).toContain(b.id);

      // 按上架状态筛选：上架 / 下架
      await pickFacet(page, "上架状态", "上架");
      await expect(rowA).toBeVisible();
      await expect(rowB).toBeVisible();
      await pickFacet(page, "上架状态", "下架");
      await expect(rowA).toHaveCount(0);
      await expect(rowB).toHaveCount(0);
      await pickFacet(page, "上架状态", "上架");

      // 单条下架：反馈明确不影响已配置输出、可撤销
      await clickRowAction(page, rowA, "下架");
      await expect(page.getByText(/已在方案中的成员仍会输出/)).toBeVisible();
      await expect(page.getByText("将从配置移除")).toHaveCount(0);
      await pickFacet(page, "上架状态", "下架");
      await expect(rowA.getByText("下架", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "撤销", exact: true }).click();
      await expect(rowA).toHaveCount(0);
      await pickFacet(page, "上架状态", "上架");
      await expect(rowA.getByText("上架", { exact: true })).toBeVisible();

      // 批量下架
      await rowA.getByRole("checkbox").check();
      await rowB.getByRole("checkbox").check();
      await toolbar.getByRole("button", { name: "批量下架" }).click();
      await expect(page.getByText(`已下架 2 个${item.entityName}`)).toBeVisible();
      await expect(rowA).toHaveCount(0);
      await expect(rowB).toHaveCount(0);
      await pickFacet(page, "上架状态", "下架");
      await expect(rowA.getByText("下架", { exact: true })).toBeVisible();
      await expect(rowB.getByText("下架", { exact: true })).toBeVisible();

      const unlistedRes = await page.request.get(`${item.listPath}?listingStatus=unlisted`);
      const unlistedIds = (
        (await unlistedRes.json()) as { items: Array<{ id: number }> }
      ).items.map((i) => i.id);
      expect(unlistedIds).toContain(a.id);
      expect(unlistedIds).toContain(b.id);
    } finally {
      await page.request.delete(item.deletePath(a.id)).catch(() => {});
      await page.request.delete(item.deletePath(b.id)).catch(() => {});
    }
  });
}

test("范围外实体不设上架状态，且全站无旧术语残留", async ({ page }) => {
  const obsoleteTerm = "\u5ba1\u6838";
  for (const nav of ["直播源", "视频解析", "爬虫包", "直播接口", "壁纸", "配置接口"] as const) {
    await page.goto("/");
    await clickNavLink(page, nav);
    await expect(page.getByRole("columnheader", { name: "上架状态" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "批量上架" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "批量下架" })).toHaveCount(0);
    await expect(page.getByText(obsoleteTerm, { exact: false })).toHaveCount(0);
  }
});
