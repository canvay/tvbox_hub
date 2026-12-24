import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";
import { test, expect, type Page } from "@playwright/test";

/** 关闭右上角 toast，避免连续保存后的浮层遮住右上角操作按钮 */
async function dismissToasts(page: Page) {
  await page.evaluate(() => {
    document
      .querySelectorAll<HTMLButtonElement>("[data-sonner-toast] button[data-close-button]")
      .forEach((button) => button.click());
  });
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
}

// 方案旅程：准备站点 → 新建方案 → 抽屉添加成员 → 表格搜索 → 拖拽排序 → flags 搭配 →
// 移出成员 → 原文视图查看 JSON → 删除方案地址失效
test("方案旅程：新建方案、抽屉添加站点、排序、flags 搭配、原文视图查看 JSON、删除", async ({
  page,
}) => {
  await page.goto("/");

  // 准备：两个未关联站点的站点接口（走 API 省步骤）
  const siteIds: Record<string, number> = {};
  const mkSite = async (name: string) => {
    const res = await page.request.post("/api/sites", {
      data: {
        name,
        type: 1,
        url: `https://${name}.example.com/api.php/provide/vod`,
        siteId: null,
      },
    });
    expect(res.status()).toBe(201);
    siteIds[name] = ((await res.json()) as { id: number }).id;
  };
  await mkSite("e2e方案站甲");
  await mkSite("e2e方案站乙");
  // #188：方案制作仅上架接口可选
  const listRes = await page.request.post("/api/sites/batch/listing-status", {
    data: { ids: Object.values(siteIds), listingStatus: "listed" },
  });
  expect(listRes.status()).toBe(200);

  // 进入方案页，新建方案
  await clickNavLink(page, "配置接口");
  await page.getByRole("button", { name: "新建方案" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("方案名称").fill("e2e方案");
  await dialog.getByLabel(/slug/).fill("e2e-plan");
  await dialog.getByRole("button", { name: "添加" }).click();
  // 新建后为只读态，点「编辑」进入编辑
  await expect(page.getByText("方案详情：e2e方案")).toBeVisible();
  await expect(page.getByTestId("profile-name-view")).toHaveText("e2e方案");
  await page.getByTestId("edit-profile").click();
  await expect(page.getByText("编辑方案：e2e方案")).toBeVisible();

  // 站点成员：打开右侧抽屉，从「未管理站点」搜索并多选两个接口
  await page.getByTestId("add-sites").click();
  const drawer = page.getByTestId("site-library-drawer");
  await drawer.getByRole("tab", { name: "未管理站点" }).click();
  await drawer.getByLabel("搜索站点或接口").fill("e2e方案站");
  await drawer.getByTestId(`unmanaged-site-item-${siteIds["e2e方案站甲"]}`).check();
  await drawer.getByTestId(`unmanaged-site-item-${siteIds["e2e方案站乙"]}`).check();
  await drawer.getByTestId("site-add-confirm").click();
  await expect(drawer).toBeHidden();
  await expect(page.getByTestId(`site-row-${siteIds["e2e方案站甲"]}`)).toContainText("e2e方案站甲");
  await expect(page.getByTestId(`site-row-${siteIds["e2e方案站乙"]}`)).toContainText("e2e方案站乙");

  // 表格工具栏按名称搜索：只保留匹配行
  const siteSearch = page.getByPlaceholder("搜索站点成员（名称/地址）");
  await siteSearch.fill("站甲");
  await expect(page.getByTestId(`site-row-${siteIds["e2e方案站甲"]}`)).toBeVisible();
  await expect(page.getByTestId(`site-row-${siteIds["e2e方案站乙"]}`)).toHaveCount(0);
  await siteSearch.fill("");

  // flags 搭配：切到「视频解析」标签页后勾选 youku（池预置）
  await page.getByRole("tab", { name: "视频解析" }).click();
  await page.locator("#flag-youku").click();

  // 保存 → 输出地址内容与勾选一致
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案已保存")).toBeVisible();
  await dismissToasts(page);

  const cfg1 = (await (await page.request.get("/api/config/p/e2e-plan.json")).json()) as {
    sites: Array<{ name: string }>;
    flags: string[];
  };
  // 注意：JS sort 按 Unicode 码点，乙(U+4E59) < 甲(U+7532)
  expect(cfg1.sites.map((s) => s.name).sort()).toEqual(["e2e方案站乙", "e2e方案站甲"]);
  expect(cfg1.flags).toEqual(["youku"]);

  // 站点排序：把第 2 项拖到第 1 项，输出顺序随之对调
  const before = cfg1.sites.map((s) => s.name);
  await page.getByTestId("edit-profile").click();
  await page.getByRole("tab", { name: "影视站点" }).click();
  const handle = page.getByLabel(`拖动排序 ${before[1]}`);
  const targetRow = page.getByTestId(`site-row-${siteIds[before[0]]}`);
  await handle.scrollIntoViewIfNeeded();
  const from = await handle.boundingBox();
  const to = await targetRow.boundingBox();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "保存方案" }).click();
  // 回到只读态意味着两个保存请求都已返回，避免与配置读取竞态
  await expect(page.getByText("方案详情：e2e方案")).toBeVisible();
  await dismissToasts(page);
  const reordered = (await (await page.request.get("/api/config/p/e2e-plan.json")).json()) as {
    sites: Array<{ name: string }>;
  };
  expect(reordered.sites.map((s) => s.name)).toEqual([before[1], before[0], ...before.slice(2)]);

  // 行操作「移除」移出一个站点成员 → 输出立即排除
  await page.getByTestId("edit-profile").click();
  await page.getByRole("tab", { name: "影视站点" }).click();
  await clickRowAction(page, page.getByTestId(`site-row-${siteIds["e2e方案站甲"]}`), "移除");
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案详情：e2e方案")).toBeVisible();
  await dismissToasts(page);
  const cfg2 = (await (await page.request.get("/api/config/p/e2e-plan.json")).json()) as {
    sites: Array<{ name: string }>;
  };
  expect(cfg2.sites.map((s) => s.name)).toEqual(["e2e方案站乙"]);

  // 右上角「查看内容」：内容区切换为原文 JSON 视图
  await page.getByRole("button", { name: "查看内容" }).click();
  await expect(page.getByText("方案原文：e2e方案")).toBeVisible();
  const jsonBlock = page.getByTestId("config-json-block");
  await expect(jsonBlock.getByTestId("config-json")).toBeVisible();
  const previewJson = await jsonBlock.getByTestId("config-json").innerText();
  expect(previewJson).toContain("e2e方案站乙");
  // 返回详情视图
  await page.getByRole("button", { name: "返回详情" }).click();
  await expect(page.getByTestId("profile-name-view")).toHaveText("e2e方案");

  // 删除方案 → 成员关系随之清除，配置地址立即失效
  await clickNavLink(page, "配置接口");
  const profileItem = page.getByText("e2e方案", { exact: true }).locator("xpath=ancestor::li[1]");
  await profileItem.getByRole("button", { name: "删除" }).click();
  await page.getByRole("button", { name: "确定" }).click();
  await expect(page.getByText("方案已删除")).toBeVisible();
  expect((await page.request.get("/api/config/p/e2e-plan.json")).status()).toBe(404);
});

test("新建方案弹窗空提交：字段内联错误并关联无障碍属性", async ({ page }) => {
  await page.goto("/");
  await clickNavLink(page, "配置接口");
  await page.getByRole("button", { name: "新建方案" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "添加" }).click();

  const nameInput = dialog.getByLabel("方案名称");
  await expect(nameInput).toHaveAttribute("aria-invalid", "true");
  await expect(nameInput).toHaveAttribute("aria-describedby", "profile-new-name-error");
  const nameError = dialog.locator("#profile-new-name-error");
  await expect(nameError).toHaveAttribute("role", "alert");
  await expect(nameError).toHaveText("方案名称不能为空");

  const slugInput = dialog.getByLabel(/slug/);
  await expect(slugInput).toHaveAttribute("aria-invalid", "true");
  await expect(slugInput).toHaveAttribute(
    "aria-describedby",
    "profile-new-slug-description profile-new-slug-error",
  );
  await expect(dialog.locator("#profile-new-slug-description")).toBeVisible();
  const slugError = dialog.locator("#profile-new-slug-error");
  await expect(slugError).toHaveAttribute("role", "alert");
  await expect(slugError).toHaveText("slug 不能为空");
});

test("编辑方案名称为空提交：字段内联错误并关联无障碍属性", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
  const res = await page.request.post("/api/profiles", {
    data: { name: "e2e名称为空方案", slug: "e2e-empty-name" },
  });
  expect(res.status()).toBe(201);
  try {
    await clickNavLink(page, "配置接口");
    await page.getByText("e2e名称为空方案", { exact: true }).click();
    await expect(page.getByText("方案详情：e2e名称为空方案")).toBeVisible();
    await page.getByTestId("edit-profile").click();

    const nameInput = page.getByLabel("方案名称");
    await nameInput.fill("");
    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(nameInput).toHaveAttribute("aria-invalid", "true");
    await expect(nameInput).toHaveAttribute("aria-describedby", "profile-name-error");
    const nameError = page.locator("#profile-name-error");
    await expect(nameError).toHaveAttribute("role", "alert");
    await expect(nameError).toHaveText("方案名称不能为空");
  } finally {
    await page.request.delete("/api/profiles/e2e-empty-name").catch(() => {});
  }
});

test("主从列表键盘可访问性：Tab 聚焦、Enter/Space 选择并显示删除操作", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
  const res = await page.request.post("/api/profiles", {
    data: { name: "e2e键盘方案", slug: "e2e-keyboard" },
  });
  expect(res.status()).toBe(201);
  try {
    await clickNavLink(page, "配置接口");
    const item = page.getByRole("listitem").filter({ hasText: "e2e键盘方案" });
    const selectButton = item.getByRole("button", { name: /e2e键盘方案/ });
    const deleteButton = item.getByRole("button", { name: "删除" });

    await selectButton.focus();
    await expect(selectButton).toBeFocused();
    // 键盘聚焦列表项时操作区可见且可 Tab 进入删除按钮
    await expect(deleteButton.locator("..")).toHaveCSS("opacity", "1");
    await page.keyboard.press("Tab");
    await expect(deleteButton).toBeFocused();

    // Enter 选中并打开详情
    await selectButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("方案详情：e2e键盘方案")).toBeVisible();
    await expect(selectButton).toHaveAttribute("aria-current", "true");

    // Space 同样可选中默认方案
    const defaultItem = page.getByRole("listitem").filter({ hasText: "默认方案" });
    const defaultSelect = defaultItem.getByRole("button").first();
    await defaultSelect.focus();
    await page.keyboard.press(" ");
    await expect(page.getByText("方案详情：默认方案")).toBeVisible();
  } finally {
    await page.request.delete("/api/profiles/e2e-keyboard").catch(() => {});
  }
});

test("方案编辑站点区：站点库 / 未管理站点添加、接口切换、批量移除", async ({ page }) => {
  await page.goto("/");
  // 等应用就绪再发 API 请求
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  // 准备：一个影视站点 + 两个接口；另有一个未关联站点的接口
  const resourceSiteRes = await page.request.post("/api/resource-sites", {
    data: { host: "e2e-lib.example.com", name: "e2e站点库站" },
  });
  expect(resourceSiteRes.status()).toBe(201);
  const resourceSite = (await resourceSiteRes.json()) as { id: number };
  const createdSiteIds: number[] = [];
  const mkInterface = async (name: string, siteId: number | null) => {
    const res = await page.request.post("/api/sites", {
      data: {
        name,
        type: 1,
        url: `https://e2e-lib.example.com/${encodeURIComponent(name)}.php/provide/vod`,
        siteId,
      },
    });
    expect(res.status()).toBe(201);
    const body = (await res.json()) as { id: number };
    createdSiteIds.push(body.id);
    return body;
  };
  const ifaceA = await mkInterface("e2e库接口甲", resourceSite.id);
  const ifaceB = await mkInterface("e2e库接口乙", resourceSite.id);
  const unmanaged = await mkInterface("e2e未管理接口", null);
  // #188：方案制作仅上架站点与上架接口可选
  const listRes = await page.request.post("/api/sites/batch/listing-status", {
    data: { ids: createdSiteIds, listingStatus: "listed" },
  });
  expect(listRes.status()).toBe(200);
  const listSiteRes = await page.request.post("/api/resource-sites/batch/listing-status", {
    data: { ids: [resourceSite.id], listingStatus: "listed" },
  });
  expect(listSiteRes.status()).toBe(200);

  try {
    await clickNavLink(page, "配置接口");
    await page.getByRole("button", { name: "新建方案" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("方案名称").fill("e2e站点库方案");
    await dialog.getByLabel(/slug/).fill("e2e-site-library");
    await dialog.getByRole("button", { name: "添加" }).click();
    await expect(page.getByText("方案详情：e2e站点库方案")).toBeVisible();
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();

    // 抽屉：站点库选站点（取默认接口甲），再从未管理站点选接口
    await page.getByTestId("add-sites").click();
    const drawer = page.getByTestId("site-library-drawer");
    await drawer.getByLabel("搜索站点或接口").fill("e2e站点库站");
    await drawer.getByTestId(`site-library-item-${resourceSite.id}`).check();
    await drawer.getByRole("tab", { name: "未管理站点" }).click();
    await drawer.getByLabel("搜索站点或接口").fill("e2e未管理接口");
    await drawer.getByTestId(`unmanaged-site-item-${unmanaged.id}`).check();
    await drawer.getByTestId("site-add-confirm").click();
    await expect(drawer).toBeHidden();

    const rowA = page.getByTestId(`site-row-${ifaceA.id}`);
    await expect(rowA).toContainText("e2e库接口甲");
    await expect(rowA).toContainText("e2e站点库站");
    await expect(page.getByTestId(`site-row-${unmanaged.id}`)).toContainText("e2e未管理接口");

    // 先设置覆盖，再切换接口：覆盖设置迁移到新接口
    await clickRowAction(page, rowA, "站点设置");
    const override = page.getByRole("dialog");
    await override.getByLabel("参与全局搜索").click();
    await page.getByRole("option", { name: "否", exact: true }).click();
    await override.getByRole("button", { name: /确\s*定/ }).click();

    await page.getByLabel("切换接口 e2e库接口甲").click();
    const swapDialog = page.getByRole("dialog", { name: /切换接口：e2e站点库站/ });
    await swapDialog.getByRole("radio", { name: "选择接口 e2e库接口乙" }).click();
    await swapDialog.getByTestId("swap-confirm").click();
    const rowB = page.getByTestId(`site-row-${ifaceB.id}`);
    await expect(rowB).toContainText("e2e库接口乙");
    await expect(page.getByTestId(`site-row-${ifaceA.id}`)).toHaveCount(0);
    await clickRowAction(page, rowB, "站点设置");
    const migratedOverride = page.getByRole("dialog");
    await expect(migratedOverride.getByLabel("参与全局搜索")).toContainText("否");
    await migratedOverride.getByRole("button", { name: "取消" }).click();

    // 表格勾选 + 浮动批量条移除
    await page.getByRole("checkbox", { name: "选择 e2e未管理接口" }).check();
    await page.getByRole("button", { name: "批量移除" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "确定" }).click();
    await expect(page.getByTestId(`site-row-${unmanaged.id}`)).toHaveCount(0);

    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存")).toBeVisible();
    const cfg = (await (await page.request.get("/api/config/p/e2e-site-library.json")).json()) as {
      sites: Array<{ name: string; api: string; searchable?: number }>;
    };
    expect(cfg.sites).toHaveLength(1);
    expect(cfg.sites[0]!.api).toContain(encodeURIComponent("e2e库接口乙"));
    expect(cfg.sites[0]!.name).toBe("e2e站点库站");
    expect(cfg.sites[0]!.searchable).toBe(0);
  } finally {
    await page.request.delete("/api/profiles/e2e-site-library").catch(() => {});
    for (const id of createdSiteIds) await page.request.delete(`/api/sites/${id}`);
    await page.request.delete(`/api/resource-sites/${resourceSite.id}`);
  }
});

test("方案编辑视频解析与外观：已选解析接口、标记已选/剩余、壁纸卡片选用", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const profileRes = await page.request.post("/api/profiles", {
    data: { name: "e2e解析外观方案", slug: "e2e-editors" },
  });
  expect(profileRes.status()).toBe(201);
  // 库中未选入方案的解析器与标记：用于验证解析接口只列已选、标记库剩余可勾选加入
  const unusedParseRes = await page.request.post("/api/parses", {
    data: { name: "e2e未选解析", type: 1, url: "https://parse.example.com/unused" },
  });
  expect(unusedParseRes.status()).toBe(201);
  const selectedParseRes = await page.request.post("/api/parses", {
    data: { name: "e2e方案解析", type: 1, url: "https://parse.example.com/e2e" },
  });
  expect(selectedParseRes.status()).toBe(201);
  const poolFlagRes = await page.request.post("/api/settings-pools/flags", {
    data: { value: "e2e方案标记" },
  });
  expect(poolFlagRes.status()).toBe(201);
  const poolFlag2Res = await page.request.post("/api/settings-pools/flags", {
    data: { value: "e2e方案待删标记" },
  });
  expect(poolFlag2Res.status()).toBe(201);
  const wallpaperARes = await page.request.post("/api/settings-pools/wallpapers", {
    data: { name: "e2e方案壁纸甲", url: "https://img.example.com/e2e-plan-wall-a.jpg" },
  });
  expect(wallpaperARes.status()).toBe(201);
  const wallpaperA = (await wallpaperARes.json()) as { id: number };
  const wallpaperBRes = await page.request.post("/api/settings-pools/wallpapers", {
    data: { name: "e2e方案壁纸乙", url: "https://img.example.com/e2e-plan-wall-b.jpg" },
  });
  expect(wallpaperBRes.status()).toBe(201);
  const wallpaperB = (await wallpaperBRes.json()) as { id: number };

  try {
    await clickNavLink(page, "配置接口");
    await page.getByText("e2e解析外观方案", { exact: true }).click();
    await expect(page.getByText("方案详情：e2e解析外观方案")).toBeVisible();
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "视频解析" }).click();

    // 解析接口：表格只展示当前方案已选接口；从解析接口库抽屉搜索添加
    await expect(page.getByText("e2e方案解析")).toHaveCount(0);
    await expect(page.getByText("e2e未选解析")).toHaveCount(0);
    await page.getByTestId("add-parse").click();
    const parseDrawer = page.getByTestId("parse-add-drawer");
    await parseDrawer.getByLabel("搜索解析接口").fill("e2e方案解析");
    await parseDrawer.getByRole("checkbox", { name: "选择解析接口 e2e方案解析" }).check();
    await parseDrawer.getByTestId("parse-add-confirm").click();
    await expect(parseDrawer).toBeHidden();
    await expect(page.getByRole("link", { name: "https://parse.example.com/e2e" })).toBeVisible();
    await expect(page.getByRole("button", { name: "编辑 e2e方案解析" })).toHaveCount(0);
    await expect(page.getByText("e2e未选解析")).toHaveCount(0);

    // 解析标记：不再提供新增输入；从标记库剩余勾选加入当前方案；已选标记可移除回剩余区
    await expect(page.getByLabel("新增标记")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "解析接口", exact: true })).toBeVisible();
    await page.getByRole("checkbox", { name: "e2e方案标记" }).click();
    await expect(page.getByTestId("flag-selected-e2e方案标记")).toBeVisible();
    await page.getByRole("checkbox", { name: "e2e方案待删标记" }).click();
    await expect(page.getByTestId("flag-selected-e2e方案待删标记")).toBeVisible();
    await page.getByRole("button", { name: "移除标记 e2e方案待删标记" }).click();
    await expect(page.getByTestId("flag-selected-e2e方案待删标记")).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: "e2e方案待删标记" })).toBeVisible();

    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存")).toBeVisible();
    await dismissToasts(page);
    const cfgParses = (await (await page.request.get("/api/config/p/e2e-editors.json")).json()) as {
      parses: Array<{ name: string; url: string }>;
      flags: string[];
    };
    expect(cfgParses.parses.find((p) => p.name === "e2e方案解析")).toMatchObject({
      url: "https://parse.example.com/e2e",
    });
    expect(cfgParses.parses.some((p) => p.name === "e2e未选解析")).toBe(false);
    expect(cfgParses.flags).toContain("e2e方案标记");
    expect(cfgParses.flags).not.toContain("e2e方案待删标记");

    // 外观：编辑区只展示当前壁纸与「选择壁纸」按钮；抽屉中搜索并选择；支持取消选择；缩略图预览
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "外观与系统" }).click();
    await expect(page.getByText("未选择壁纸")).toBeVisible();
    await expect(page.getByTestId("add-wallpaper")).toHaveCount(0);
    await expect(page.getByTestId("wallpaper-none")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /编辑 壁纸/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /删除 壁纸/ })).toHaveCount(0);

    await page.getByTestId("open-wallpaper-picker").click();
    const wallpaperDrawer = page.getByTestId("wallpaper-picker-drawer");
    await expect(wallpaperDrawer).toBeVisible();
    await expect(wallpaperDrawer.getByText("e2e方案壁纸甲", { exact: true })).toBeVisible();
    await expect(wallpaperDrawer.getByText("e2e方案壁纸乙", { exact: true })).toBeVisible();
    await wallpaperDrawer.getByLabel("搜索壁纸").fill("壁纸甲");
    await expect(wallpaperDrawer.getByText("e2e方案壁纸乙", { exact: true })).toHaveCount(0);
    await wallpaperDrawer.getByRole("checkbox", { name: "选择壁纸 e2e方案壁纸甲" }).check();
    await expect(wallpaperDrawer).toBeHidden();
    await expect(page.getByTestId(`wallpaper-current-${wallpaperA.id}`)).toBeVisible();
    // 已选壁纸支持取消选择
    await page.getByTestId(`wallpaper-clear-${wallpaperA.id}`).click();
    await expect(page.getByText("未选择壁纸")).toBeVisible();
    // 重新打开抽屉选择替换壁纸
    await page.getByTestId("open-wallpaper-picker").click();
    await expect(wallpaperDrawer).toBeVisible();
    await wallpaperDrawer.getByRole("checkbox", { name: "选择壁纸 e2e方案壁纸乙" }).check();
    await expect(wallpaperDrawer).toBeHidden();
    await expect(page.getByTestId(`wallpaper-current-${wallpaperB.id}`)).toBeVisible();
    await expect(page.getByTestId(`wallpaper-current-${wallpaperA.id}`)).toHaveCount(0);

    await page.getByRole("button", { name: "预览壁纸 e2e方案壁纸乙" }).click();
    await expect(page.getByRole("dialog").getByText("e2e方案壁纸乙")).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案已保存").last()).toBeVisible();
    const cfgSystem = (await (await page.request.get("/api/config/p/e2e-editors.json")).json()) as {
      wallpaper?: string;
    };
    expect(cfgSystem.wallpaper).toBe("https://img.example.com/e2e-plan-wall-b.jpg");
  } finally {
    await page.request.delete("/api/profiles/e2e-editors").catch(() => {});
    const pools = (await (await page.request.get("/api/settings-pools")).json()) as {
      wallpapers: Array<{ id: number; name: string }>;
      flags: Array<{ id: number; value: string }>;
    };
    for (const name of ["e2e方案壁纸甲", "e2e方案壁纸乙"]) {
      const wallpaper = pools.wallpapers.find((w) => w.name === name);
      if (wallpaper) await page.request.delete(`/api/settings-pools/wallpapers/${wallpaper.id}`);
    }
    for (const value of ["e2e方案标记", "e2e方案待删标记"]) {
      const flag = pools.flags.find((f) => f.value === value);
      if (flag) await page.request.delete(`/api/settings-pools/flags/${flag.id}`);
    }
    const parses = (await (await page.request.get("/api/parses")).json()) as {
      items: Array<{ id: number; name: string }>;
    };
    for (const name of ["e2e方案解析", "e2e未选解析"]) {
      const parse = parses.items.find((p) => p.name === name);
      if (parse) await page.request.delete(`/api/parses/${parse.id}`);
    }
  }
});
