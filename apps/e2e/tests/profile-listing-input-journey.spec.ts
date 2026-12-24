import { expect, test, type Page } from "@playwright/test";
import { clickNavLink } from "./nav";

/**
 * #188 方案制作前端输入限制与空输出警告：
 * 1. 添加站点抽屉「站点库」仅「站点上架 且 至少一个已上架接口」可选，不可选项禁用并挂原因徽标；
 *    默认接口已下架时仍可添加站点，取其他已上架接口中 id 最小的一个；
 * 2.「未管理站点」tab 仅上架接口可选；
 * 3. 切换接口弹窗候选仅上架接口，当前已下架接口保留显示并标「当前接口 · 已下架」；
 * 4. 选择频道组校验组上架且组内至少一个已上架频道，不可选项禁用并挂原因徽标；
 * 5. 有效输出为空时显示警告，不回滚保留上一份可用配置；配置输出无后端上架门禁。
 */
test.setTimeout(90_000);

async function setListingStatus(
  page: Page,
  path: string,
  ids: number[],
  listingStatus: "listed" | "unlisted",
) {
  const res = await page.request.post(path, { data: { ids, listingStatus } });
  expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
}

async function postJson<T>(page: Page, path: string, data: Record<string, unknown>): Promise<T> {
  const res = await page.request.post(path, { data });
  expect(res.status(), `${path}: ${await res.text()}`).toBe(201);
  return (await res.json()) as T;
}

async function createProfile(page: Page, name: string, slug: string) {
  const created = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/profiles"),
  );
  // 新建后 [selectedId] 的异步成员回填会 setMode("view")，需等它完成再进编辑态
  const membersLoaded = page.waitForResponse(
    (r) => r.request().method() === "GET" && /\/api\/profiles\/\d+\/members/.test(r.url()),
  );
  await clickNavLink(page, "配置接口");
  await page.getByRole("button", { name: "新建方案" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("方案名称").fill(name);
  await dialog.getByLabel(/slug/).fill(slug);
  await dialog.getByRole("button", { name: "添加" }).click();
  await created;
  await membersLoaded;
  await expect(page.getByText(`方案详情：${name}`)).toBeVisible();
  await page.getByTestId("edit-profile").click();
}

async function selectProfile(page: Page, name: string) {
  await page.getByText(name, { exact: true }).click();
  await expect(page.getByText(`方案详情：${name}`)).toBeVisible();
  await page.getByTestId("edit-profile").click();
}

test("#188 站点库 / 未管理站点 / 切换接口按上架状态限制并给出原因徽标", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const siteIds: number[] = [];
  const resourceSiteIds: number[] = [];
  const profileSlug = "e2e188-site-input";
  const mkInterface = async (name: string, host: string, siteId: number | null) => {
    const body = await postJson<{ id: number; listingStatus: string }>(page, "/api/sites", {
      name,
      type: 1,
      url: `https://${host}/${encodeURIComponent(name)}.php/provide/vod`,
      siteId,
    });
    siteIds.push(body.id);
    return body;
  };

  // 站点 A：上架，默认接口已下架（#187 边界），另有已上架接口甲 / 丙
  const siteA = await postJson<{ id: number }>(page, "/api/resource-sites", {
    host: "e2e188-site-a.example.com",
    name: "e2e188上架站",
  });
  resourceSiteIds.push(siteA.id);
  const defaultDelisted = await mkInterface("e2e188默认已下架接口", siteA.host, siteA.id);
  const listedFirst = await mkInterface("e2e188已上架接口甲", siteA.host, siteA.id);
  const listedThird = await mkInterface("e2e188已上架接口丙", siteA.host, siteA.id);
  const listedFourth = await mkInterface("e2e188已上架接口丁", siteA.host, siteA.id);
  // 站点 B：未上架，但接口已上架 → 原因「站点未上架」
  const siteB = await postJson<{ id: number }>(page, "/api/resource-sites", {
    host: "e2e188-site-b.example.com",
    name: "e2e188未上架站",
  });
  resourceSiteIds.push(siteB.id);
  const listedOnUnlistedSite = await mkInterface("e2e188未上架站接口", siteB.host, siteB.id);
  // 站点 C：上架，但无任何已上架接口 → 原因「无已上架接口」
  const siteC = await postJson<{ id: number }>(page, "/api/resource-sites", {
    host: "e2e188-site-c.example.com",
    name: "e2e188无上架接口站",
  });
  resourceSiteIds.push(siteC.id);
  await mkInterface("e2e188无上架接口站接口", siteC.host, siteC.id);

  // 未管理 tab：一个上架接口、一个下架接口
  const unmanagedListed = await mkInterface("e2e188未管理已上架", "e2e188-free.example.com", null);
  const unmanagedUnlisted = await mkInterface(
    "e2e188未管理未上架",
    "e2e188-free.example.com",
    null,
  );

  try {
    await setListingStatus(
      page,
      "/api/sites/batch/listing-status",
      [
        listedFirst.id,
        listedThird.id,
        listedFourth.id,
        listedOnUnlistedSite.id,
        unmanagedListed.id,
      ],
      "listed",
    );
    await setListingStatus(
      page,
      "/api/resource-sites/batch/listing-status",
      [siteA.id, siteC.id],
      "listed",
    );
    await page.request.put(`/api/resource-sites/${siteA.id}`, {
      data: { defaultInterfaceId: defaultDelisted.id },
    });
    // 先上架默认接口以满足后端「只有上架接口才能设为默认」，随后下架默认接口模拟 #187 边界
    await setListingStatus(page, "/api/sites/batch/listing-status", [defaultDelisted.id], "listed");
    await page.request.put(`/api/resource-sites/${siteA.id}`, {
      data: { defaultInterfaceId: defaultDelisted.id },
    });
    await setListingStatus(
      page,
      "/api/sites/batch/listing-status",
      [defaultDelisted.id],
      "unlisted",
    );

    await createProfile(page, "e2e188站点输入方案", profileSlug);
    await page.getByTestId("add-sites").click();
    const drawer = page.getByTestId("site-library-drawer");

    // 站点库：未上架站 / 无已上架接口站禁用并挂原因徽标（不隐藏）
    const itemB = drawer.locator("li", { hasText: "e2e188未上架站" });
    await expect(itemB).toBeVisible();
    await expect(drawer.getByTestId(`site-library-item-${siteB.id}`)).toBeDisabled();
    await expect(itemB.getByText("站点未上架", { exact: true })).toBeVisible();
    const itemC = drawer.locator("li", { hasText: "e2e188无上架接口站" });
    await expect(itemC).toBeVisible();
    await expect(drawer.getByTestId(`site-library-item-${siteC.id}`)).toBeDisabled();
    await expect(itemC.getByText("无已上架接口", { exact: true })).toBeVisible();
    // 默认接口已下架但站点上架且存在已上架接口 → 可添加，不禁用、无「无已上架接口」
    const itemA = drawer.locator("li", { hasText: "e2e188上架站" });
    await expect(drawer.getByTestId(`site-library-item-${siteA.id}`)).toBeEnabled();
    await expect(itemA.getByText("无已上架接口")).toHaveCount(0);
    await drawer.getByTestId(`site-library-item-${siteA.id}`).check();

    // 未管理站点 tab：仅上架接口可选，下架行禁用 + 「未上架」徽标
    await drawer.getByRole("tab", { name: "未管理站点" }).click();
    const freeUnlisted = drawer.locator("li", { hasText: "e2e188未管理未上架" });
    await expect(drawer.getByTestId(`unmanaged-site-item-${unmanagedListed.id}`)).toBeEnabled();
    await expect(drawer.getByTestId(`unmanaged-site-item-${unmanagedUnlisted.id}`)).toBeDisabled();
    await expect(freeUnlisted.getByText("未上架", { exact: true })).toBeVisible();
    await drawer.getByTestId(`unmanaged-site-item-${unmanagedListed.id}`).check();
    await drawer.getByTestId("site-add-confirm").click();
    await expect(drawer).toBeHidden();

    // 站点 A 取其他已上架接口中 id 最小（创建最早）的接口甲；下架的默认接口不入方案
    await expect(page.getByTestId(`site-row-${listedFirst.id}`)).toBeVisible();
    await expect(page.getByTestId(`site-row-${defaultDelisted.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`site-row-${unmanagedListed.id}`)).toBeVisible();

    // 切换接口弹窗：已下架候选（默认已下架接口）不列出，仅上架候选
    await page.getByLabel(`切换接口 ${listedFirst.name}`).click();
    const swap = page.getByRole("dialog", { name: /切换接口：e2e188上架站/ });
    await expect(swap.getByTestId(`swap-option-${listedFirst.id}`)).toBeVisible();
    await expect(swap.getByTestId(`swap-option-${listedThird.id}`)).toBeVisible();
    await expect(swap.getByTestId(`swap-option-${listedFourth.id}`)).toBeVisible();
    await expect(swap.getByTestId(`swap-option-${defaultDelisted.id}`)).toHaveCount(0);
    await expect(swap.getByText("当前接口", { exact: true })).toBeVisible();
    await swap.getByRole("button", { name: "取消" }).click();

    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存")).toBeVisible();

    // 把当前已选接口下架：切换弹窗中仍可见并标「当前接口 · 已下架」，且不可选
    await setListingStatus(page, "/api/sites/batch/listing-status", [listedFirst.id], "unlisted");
    await page.reload();
    await selectProfile(page, "e2e188站点输入方案");
    await page.getByRole("tab", { name: "影视站点" }).click();
    await page.getByLabel(`切换接口 ${listedFirst.name}`).click();
    const swap2 = page.getByRole("dialog", { name: /切换接口：e2e188上架站/ });
    const currentOption = swap2.getByTestId(`swap-option-${listedFirst.id}`);
    await expect(currentOption).toBeVisible();
    await expect(currentOption).toBeDisabled();
    await expect(currentOption.getByText("当前接口 · 已下架", { exact: true })).toBeVisible();
    await expect(swap2.getByTestId(`swap-option-${listedThird.id}`)).toBeEnabled();
    await expect(swap2.getByTestId(`swap-option-${listedFourth.id}`)).toBeEnabled();
    await expect(swap2.getByTestId(`swap-option-${defaultDelisted.id}`)).toHaveCount(0);

    // 配置输出无后端门禁：已下架的当前成员仍照常输出
    const cfg = (await (await page.request.get(`/api/config/p/${profileSlug}.json`)).json()) as {
      sites: Array<{ name: string }>;
    };
    expect(cfg.sites.map((s) => s.name)).toContain("e2e188上架站");
    await swap2.getByRole("button", { name: "取消" }).click();

    // 把所有候选接口下架：按 #191 阈值，无上架接口时不再出现切换按钮，显示纯文本地址
    await setListingStatus(
      page,
      "/api/sites/batch/listing-status",
      [listedThird.id, listedFourth.id],
      "unlisted",
    );
    await page.reload();
    await selectProfile(page, "e2e188站点输入方案");
    await page.getByRole("tab", { name: "影视站点" }).click();
    await expect(page.getByLabel(`切换接口 ${listedFirst.name}`)).toHaveCount(0);
    await expect(page.getByTestId(`site-row-${listedFirst.id}`)).toContainText(
      `https://${siteA.host}/${encodeURIComponent(listedFirst.name)}.php/provide/vod`,
    );
  } finally {
    await page.request.delete(`/api/profiles/${profileSlug}`).catch(() => {});
    for (const id of siteIds) await page.request.delete(`/api/sites/${id}`).catch(() => {});
    for (const id of resourceSiteIds) {
      await page.request.delete(`/api/resource-sites/${id}`).catch(() => {});
    }
  }
});

test("#188 选择频道组校验频道组上架且组内至少一个已上架频道", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const groupIds: number[] = [];
  const profileSlug = "e2e188-group-input";
  const mkGroup = async (name: string) => {
    const body = await postJson<{ id: number }>(page, "/api/lives", { name });
    groupIds.push(body.id);
    return body;
  };
  const mkChannel = async (groupId: number, name: string) => {
    const body = await postJson<{ id: number }>(page, `/api/lives/${groupId}/channels`, {
      name,
      urls: [{ url: `https://e2e188.example.com/${encodeURIComponent(name)}.m3u8` }],
    });
    return body;
  };

  const unlistedGroup = await mkGroup("e2e188未上架频道组");
  const unlistedGroupChannel = await mkChannel(unlistedGroup.id, "e2e188未上架组的频道");
  const emptyGroup = await mkGroup("e2e188无上架频道组");
  const unlistedChannel = await mkChannel(emptyGroup.id, "e2e188下架频道");
  const validGroup = await mkGroup("e2e188可用频道组");
  const listedChannel = await mkChannel(validGroup.id, "e2e188上架频道");

  try {
    await setListingStatus(
      page,
      "/api/lives/channels/batch/listing-status",
      [unlistedGroupChannel.id, listedChannel.id],
      "listed",
    );
    await setListingStatus(
      page,
      "/api/lives/batch/listing-status",
      [emptyGroup.id, validGroup.id],
      "listed",
    );

    await createProfile(page, "e2e188频道组输入方案", profileSlug);
    await page.getByRole("tab", { name: "直播频道" }).click();
    await page.getByTestId("add-live-member").click();
    const drawer = page.getByTestId("live-add-drawer");

    const unlistedOption = drawer.locator("li", { hasText: "e2e188未上架频道组" });
    await expect(drawer.getByTestId(`live-option-group-${unlistedGroup.id}`)).toBeDisabled();
    await expect(unlistedOption.getByText("频道组未上架", { exact: true })).toBeVisible();

    const emptyOption = drawer.locator("li", { hasText: "e2e188无上架频道组" });
    await expect(drawer.getByTestId(`live-option-group-${emptyGroup.id}`)).toBeDisabled();
    await expect(emptyOption.getByText("无已上架频道", { exact: true })).toBeVisible();

    await expect(drawer.getByTestId(`live-option-group-${validGroup.id}`)).toBeEnabled();
    await drawer.getByTestId(`live-option-group-${validGroup.id}`).check();
    await drawer.getByTestId("live-add-confirm").click();
    await expect(drawer).toBeHidden();

    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存")).toBeVisible();
    expect(await (await page.request.get(`/api/config/p/${profileSlug}.txt`)).text()).toContain(
      "e2e188上架频道",
    );
    expect(unlistedChannel.id).toBeGreaterThan(0);
  } finally {
    await page.request.delete(`/api/profiles/${profileSlug}`).catch(() => {});
    for (const id of groupIds) await page.request.delete(`/api/lives/${id}`).catch(() => {});
  }
});

test("#188 有效输出为空时警告且不回滚，配置输出无后端上架门禁", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const siteIds: number[] = [];
  const groupIds: number[] = [];
  const profileSlug = "e2e188-empty-output";

  try {
    await createProfile(page, "e2e188空输出方案", profileSlug);
    const warning = page.getByTestId("empty-output-warning");
    await expect(warning).toBeVisible();
    await expect(warning).toContainText("方案没有成员，输出为空配置");
    await expect(warning).toHaveAttribute("role", "alert");
    // 警告不阻断复制
    await expect(page.getByRole("button", { name: "复制" })).toBeEnabled();

    // JSON 原文视图：sites / lives / parses 均空时同样挂警告
    await page.getByTestId("cancel-edit").click();
    await page.getByRole("button", { name: "查看内容" }).click();
    await expect(page.getByTestId("config-json")).toBeVisible();
    await expect(warning).toBeVisible();
    await page.getByRole("button", { name: "返回详情" }).click();

    // 无后端门禁：直接以未上架的站点 / 频道组写入方案成员，输出照常包含
    const site = await postJson<{ id: number; listingStatus: string }>(page, "/api/sites", {
      name: "e2e188直连未上架接口",
      type: 1,
      url: "https://e2e188-direct.example.com/api.php/provide/vod",
    });
    siteIds.push(site.id);
    expect(site.listingStatus).toBe("unlisted");
    const group = await postJson<{ id: number; listingStatus: string }>(page, "/api/lives", {
      name: "e2e188直连未上架组",
    });
    groupIds.push(group.id);
    expect(group.listingStatus).toBe("unlisted");
    const channel = await postJson<{ id: number; listingStatus: string }>(
      page,
      `/api/lives/${group.id}/channels`,
      {
        name: "e2e188直连未上架频道",
        urls: [{ url: "https://e2e188-direct.example.com/live.m3u8" }],
      },
    );
    expect(channel.listingStatus).toBe("unlisted");

    const putMembers = await page.request.put(`/api/profiles/${profileSlug}/members`, {
      data: {
        siteIds: [site.id],
        parseIds: [],
        liveMembers: [{ kind: "group", id: group.id }],
      },
    });
    expect(putMembers.status()).toBe(200);
    const cfg = (await (await page.request.get(`/api/config/p/${profileSlug}.json`)).json()) as {
      sites: Array<{ name: string }>;
      lives: Array<{ group?: string }>;
    };
    expect(cfg.sites.map((s) => s.name)).toContain("e2e188直连未上架接口");
    expect(cfg.lives.map((l) => l.group)).toContain("e2e188直连未上架组");

    // 页面刷新后选中本方案：有效输出非空 → 警告消失
    await page.reload();
    await page.getByText("e2e188空输出方案", { exact: true }).click();
    await expect(page.getByText(`方案详情：e2e188空输出方案`)).toBeVisible();
    await expect(warning).toHaveCount(0);

    // 移除所有成员并保存：输出变为空，不回滚保留上一份可用配置
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();
    await page.getByLabel("选择 e2e188直连未上架接口").check();
    await page.getByRole("button", { name: "批量移除" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "确定" }).click();
    await page.getByRole("tab", { name: "直播频道" }).click();
    await page.getByTestId(`live-member-remove-group-${group.id}`).click();
    await expect(warning).toBeVisible();
    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存")).toBeVisible();
    await expect(warning).toBeVisible();
    const emptyCfg = (await (
      await page.request.get(`/api/config/p/${profileSlug}.json`)
    ).json()) as { sites: unknown[]; lives: unknown[] };
    expect(emptyCfg.sites).toEqual([]);
    expect(emptyCfg.lives).toEqual([]);
  } finally {
    await page.request.delete(`/api/profiles/${profileSlug}`).catch(() => {});
    for (const id of siteIds) await page.request.delete(`/api/sites/${id}`).catch(() => {});
    for (const id of groupIds) await page.request.delete(`/api/lives/${id}`).catch(() => {});
  }
});
