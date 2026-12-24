import { expect, test, type Page } from "@playwright/test";
import { clickNavLink } from "./nav";

/**
 * #191 编辑方案页接口列切换按钮与名称列展示：
 * 1. 接口列仅「超过一个上架接口」时显示切换按钮（hover 底色 + 整格可点），
 *    单个上架接口或未关联站点显示纯文本地址；
 * 2. 名称列接口名在上（font-medium）、站点名在下（text-xs muted），
 *    未关联站点仍显示接口名，限长省略号 + 悬停完整名称；
 * 3. 编辑态与只读态布局一致。
 */
test.setTimeout(90_000);

async function postJson<T>(page: Page, path: string, data: Record<string, unknown>): Promise<T> {
  const res = await page.request.post(path, { data });
  expect(res.status(), `${path}: ${await res.text()}`).toBe(201);
  return (await res.json()) as T;
}

async function setListingStatus(
  page: Page,
  path: string,
  ids: number[],
  listingStatus: "listed" | "unlisted",
) {
  const res = await page.request.post(path, { data: { ids, listingStatus } });
  expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
}

/** 断言名称单元格的行序、字重/字号与主次标题 tooltip */
async function expectNameLayout(
  cell: ReturnType<Page["locator"]>,
  interfaceName: string,
  siteName?: string,
) {
  const spans = cell.locator("span");
  const top = spans.first();
  await expect(top).toHaveText(interfaceName);
  await expect(top).toHaveAttribute("title", interfaceName);
  await expect(top).toHaveCSS("text-overflow", "ellipsis");
  const topStyle = await top.evaluate((el) => {
    const style = getComputedStyle(el);
    return { weight: Number(style.fontWeight), size: parseFloat(style.fontSize) };
  });
  expect(topStyle.weight).toBeGreaterThanOrEqual(500);

  if (siteName) {
    await expect(cell).toContainText(siteName);
    const sub = spans.nth(1);
    await expect(sub).toHaveText(siteName);
    await expect(sub).toHaveAttribute("title", siteName);
    await expect(sub).toHaveCSS("text-overflow", "ellipsis");
    const subStyle = await sub.evaluate((el) => {
      const style = getComputedStyle(el);
      return { size: parseFloat(style.fontSize), color: style.color };
    });
    expect(subStyle.size).toBeLessThan(topStyle.size);
    expect(subStyle.color).not.toBe(await top.evaluate((el) => getComputedStyle(el).color));
    const topBox = await top.boundingBox();
    const subBox = await sub.boundingBox();
    expect(subBox!.y).toBeGreaterThan(topBox!.y);
  } else {
    await expect(cell).not.toContainText("未关联站点");
    await expect(spans).toHaveCount(1);
  }
}

test("#191 接口列切换阈值与名称列双行展示（编辑态与只读态一致）", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const interfaceIds: number[] = [];
  const resourceSiteIds: number[] = [];
  const profileSlug = "e2e191-columns";
  const profileName = "e2e191列展示方案";
  const mkInterface = async (
    name: string,
    host: string,
    siteId: number | null,
  ): Promise<{ id: number; url: string }> => {
    const url = `https://${host}/${encodeURIComponent(name)}.php/provide/vod`;
    const body = await postJson<{ id: number }>(page, "/api/sites", {
      name,
      type: 1,
      url,
      siteId,
    });
    interfaceIds.push(body.id);
    return { id: body.id, url };
  };

  const siteMulti = await postJson<{ id: number }>(page, "/api/resource-sites", {
    host: "e2e191-multi.example.com",
    name: "e2e191多接口站",
  });
  const siteSingle = await postJson<{ id: number }>(page, "/api/resource-sites", {
    host: "e2e191-single.example.com",
    name: "e2e191单接口站",
  });
  resourceSiteIds.push(siteMulti.id, siteSingle.id);

  // 长名称用于验证省略号与完整 tooltip；站点名也刻意加长
  const longInterfaceName = "e2e191超长接口名称用于验证双行限长省略号与悬停完整名称展示效果";
  const longSiteName = "e2e191超长所属站点名称用于验证第二行限长省略号与悬停完整名称展示";
  await page.request.put(`/api/resource-sites/${siteMulti.id}`, { data: { name: longSiteName } });

  const multiA = await mkInterface(longInterfaceName, siteMulti.host, siteMulti.id);
  const multiB = await mkInterface("e2e191多接口站接口乙", siteMulti.host, siteMulti.id);
  const multiUnlisted = await mkInterface("e2e191多接口站已下架接口", siteMulti.host, siteMulti.id);
  const singleA = await mkInterface("e2e191单接口站唯一接口", siteSingle.host, siteSingle.id);
  const singleUnlisted = await mkInterface(
    "e2e191单接口站已下架接口",
    siteSingle.host,
    siteSingle.id,
  );
  const unmanaged = await mkInterface("e2e191游离接口", "e2e191-free.example.com", null);

  try {
    await setListingStatus(
      page,
      "/api/sites/batch/listing-status",
      [multiA.id, multiB.id, singleA.id, unmanaged.id],
      "listed",
    );
    await setListingStatus(
      page,
      "/api/resource-sites/batch/listing-status",
      [siteMulti.id, siteSingle.id],
      "listed",
    );

    await postJson<{ id: number }>(page, "/api/profiles", {
      name: profileName,
      slug: profileSlug,
    });
    const putMembers = await page.request.put(`/api/profiles/${profileSlug}/members`, {
      data: {
        siteIds: [multiA.id, singleA.id, unmanaged.id],
        parseIds: [],
        liveMembers: [],
      },
    });
    expect(putMembers.status(), await putMembers.text()).toBe(200);

    await clickNavLink(page, "配置接口");
    await page.getByText(profileName, { exact: true }).click();
    await expect(page.getByText(`方案详情：${profileName}`)).toBeVisible();
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();

    const editNameCell = (id: number) => page.getByTestId(`site-row-${id}`).locator("td").nth(2);
    const editInterfaceCell = (id: number) =>
      page.getByTestId(`site-row-${id}`).locator("td").nth(3);

    // 超过 1 个上架接口（站点下另有已下架接口不影响上架计数）：显示切换按钮
    const multiButton = page.getByTestId(`site-interface-${multiA.id}`);
    await expect(multiButton).toBeVisible();
    // 切换按钮整格可点，且悬停有独立底色
    const buttonBox = await multiButton.boundingBox();
    const cellBox = await editInterfaceCell(multiA.id).boundingBox();
    // 允许行边框带来的 1~2px 误差
    expect(Math.abs(buttonBox!.width - cellBox!.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(buttonBox!.height - cellBox!.height)).toBeLessThanOrEqual(2);
    const bgNormal = await multiButton.evaluate((el) => getComputedStyle(el).backgroundColor);
    await multiButton.hover();
    const bgHover = await multiButton.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bgHover).not.toBe(bgNormal);
    expect(bgHover).not.toBe("rgba(0, 0, 0, 0)");
    // 点击单元格内边距角落（非按钮文字）也能打开切换弹窗
    await page.mouse.click(cellBox!.x + 3, cellBox!.y + 3);
    await expect(page.getByRole("dialog", { name: /切换接口：/ })).toBeVisible();
    await page.getByRole("button", { name: "取消" }).click();

    // 仅 1 个上架接口（即便另有已下架接口）或未关联站点：不显示切换按钮，显示纯文本地址
    await expect(page.getByTestId(`site-interface-${singleA.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`site-interface-${unmanaged.id}`)).toHaveCount(0);
    await expect(editInterfaceCell(singleA.id).locator("button")).toHaveCount(0);
    await expect(editInterfaceCell(unmanaged.id).locator("button")).toHaveCount(0);
    await expect(editInterfaceCell(singleA.id)).toContainText(singleA.url);
    await expect(editInterfaceCell(unmanaged.id)).toContainText(unmanaged.url);

    // 名称列编辑态：接口名在上（font-medium）、站点名在下（text-xs muted），两行均限长 + tooltip
    await expectNameLayout(editNameCell(multiA.id), longInterfaceName, longSiteName);
    await expectNameLayout(editNameCell(singleA.id), "e2e191单接口站唯一接口", "e2e191单接口站");
    await expectNameLayout(editNameCell(unmanaged.id), "e2e191游离接口");

    // 取消编辑进入只读态，验证布局一致
    await page.getByRole("button", { name: "取消编辑" }).click();
    await expect(page.getByText(`方案详情：${profileName}`)).toBeVisible();
    const readonlyRow = (name: string) => page.locator("tbody tr").filter({ hasText: name });
    await expectNameLayout(
      readonlyRow(longInterfaceName).locator("td").first(),
      longInterfaceName,
      longSiteName,
    );
    await expectNameLayout(readonlyRow("e2e191游离接口").locator("td").first(), "e2e191游离接口");
    await expect(readonlyRow(longInterfaceName).locator("td").nth(1)).toContainText(multiA.url);
    await expect(readonlyRow(longInterfaceName).locator("button")).toHaveCount(0);
    // 已下架接口不进入方案成员
    await expect(page.getByTestId(`site-row-${multiUnlisted.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`site-row-${singleUnlisted.id}`)).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/profiles/${profileSlug}`).catch(() => {});
    for (const id of interfaceIds) await page.request.delete(`/api/sites/${id}`).catch(() => {});
    for (const id of resourceSiteIds) {
      await page.request.delete(`/api/resource-sites/${id}`).catch(() => {});
    }
  }
});
