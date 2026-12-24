import { expect, test, type Page } from "@playwright/test";
import { clickNavLink } from "./nav";

/**
 * #192 编辑方案页搜索范围收敛到站点成员列表：
 * 1. 搜索框 placeholder 明确作用域「搜索站点成员（名称/地址）」；
 * 2. 输入搜索词仅过滤站点成员列表，频道列表与其他内容不受影响；
 * 3. 清空搜索后站点成员列表恢复。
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

test("#192 搜索仅过滤站点成员列表，频道列表等其他内容不过滤，清空后恢复", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const profileSlug = "e2e192-search-scope";
  const profileName = "e2e192搜索范围方案";
  const match = "e2e192甲";
  const other = "e2e192乙";
  const siteIds: number[] = [];
  const resourceSiteIds: number[] = [];
  const groupIds: number[] = [];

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
  const mkGroup = async (name: string, channelName: string) => {
    const group = await postJson<{ id: number }>(page, "/api/lives", { name });
    groupIds.push(group.id);
    const channel = await postJson<{ id: number }>(page, `/api/lives/${group.id}/channels`, {
      name: channelName,
      urls: [{ url: `http://localhost:3198/${group.id}.m3u8` }],
    });
    await setListingStatus(
      page,
      "/api/lives/channels/batch/listing-status",
      [channel.id],
      "listed",
    );
    await setListingStatus(page, "/api/lives/batch/listing-status", [group.id], "listed");
    return group.id;
  };

  // 两组成员名称都含同一前缀，仅「甲」匹配搜索词，用于检验频道列表是否被误过滤
  const resourceA = await mkResourceSite("e2e192-a.example.com", `${match}站点`);
  const resourceB = await mkResourceSite("e2e192-b.example.com", `${other}站点`);
  const siteA = await mkSite(`${match}接口`, "e2e192-a.example.com", resourceA);
  const siteB = await mkSite(`${other}接口`, "e2e192-b.example.com", resourceB);
  await setListingStatus(page, "/api/sites/batch/listing-status", [siteA, siteB], "listed");
  await setListingStatus(
    page,
    "/api/resource-sites/batch/listing-status",
    [resourceA, resourceB],
    "listed",
  );

  const groupA = await mkGroup(`${match}频道组`, `${match}频道`);
  const groupB = await mkGroup(`${other}频道组`, `${other}频道`);

  try {
    await postJson<{ id: number }>(page, "/api/profiles", {
      name: profileName,
      slug: profileSlug,
    });
    const putMembers = await page.request.put(`/api/profiles/${profileSlug}/members`, {
      data: {
        siteIds: [siteA, siteB],
        parseIds: [],
        liveMembers: [
          { kind: "group", id: groupA },
          { kind: "group", id: groupB },
        ],
      },
    });
    expect(putMembers.status(), await putMembers.text()).toBe(200);

    await clickNavLink(page, "配置接口");
    await page.getByText(profileName, { exact: true }).click();
    await expect(page.getByText(`方案详情：${profileName}`)).toBeVisible();
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();

    // 1. placeholder 明确作用域
    const siteSearch = page.getByPlaceholder("搜索站点成员（名称/地址）");
    await expect(siteSearch).toBeVisible();
    await expect(page.getByTestId(`site-row-${siteA}`)).toBeVisible();
    await expect(page.getByTestId(`site-row-${siteB}`)).toBeVisible();

    // 2. 搜索仅过滤站点成员列表
    await siteSearch.fill(match);
    await expect(page.getByTestId(`site-row-${siteA}`)).toBeVisible();
    await expect(page.getByTestId(`site-row-${siteB}`)).toHaveCount(0);
    // 成员总数（其他内容）不随搜索变化
    await expect(page.getByText("站点成员（已选 2）")).toBeVisible();
    // 同页「添加站点」抽屉的站点库不被站点成员搜索词过滤
    await page.getByTestId("add-sites").click();
    const drawer = page.getByTestId("site-library-drawer");
    await expect(drawer.getByLabel("搜索站点或接口")).toHaveValue("");
    await expect(drawer.getByTestId(`site-library-item-${resourceA}`)).toBeVisible();
    await expect(drawer.getByTestId(`site-library-item-${resourceB}`)).toBeVisible();
    await drawer.getByRole("button", { name: "取消" }).click();
    await expect(drawer).toBeHidden();

    // 3. 频道列表不过滤：切到「直播频道」两组均完整显示
    await page.getByRole("tab", { name: "直播频道" }).click();
    const liveList = page.getByTestId("live-members-list");
    await expect(liveList.getByTestId(`live-row-group-${groupA}`)).toBeVisible();
    await expect(liveList.getByTestId(`live-row-group-${groupB}`)).toBeVisible();
    await expect(liveList).toContainText(`${match}频道组`);
    await expect(liveList).toContainText(`${other}频道组`);

    // 4. 清空搜索后站点成员列表恢复
    await page.getByRole("tab", { name: "影视站点" }).click();
    await siteSearch.fill("");
    await expect(page.getByTestId(`site-row-${siteA}`)).toBeVisible();
    await expect(page.getByTestId(`site-row-${siteB}`)).toBeVisible();
  } finally {
    await page.request.delete(`/api/profiles/${profileSlug}`).catch(() => {});
    for (const id of groupIds) await page.request.delete(`/api/lives/${id}`).catch(() => {});
    for (const id of siteIds) await page.request.delete(`/api/sites/${id}`).catch(() => {});
    for (const id of resourceSiteIds) {
      await page.request.delete(`/api/resource-sites/${id}`).catch(() => {});
    }
  }
});
