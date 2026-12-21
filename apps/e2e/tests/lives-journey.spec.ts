import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";
import { test, expect } from "@playwright/test";

// 直播频道/频道分组旅程：分组与频道分页维护 → 入默认方案成员 → live.txt 输出 → 移出成员不输出 → txt 导入导出
test("直播频道/频道分组旅程：分页维护、成员关系、live.txt 输出、txt 导入", async ({ page }) => {
  await page.goto("/");

  // 旧「频道管理」路由兼容：#/lives 落到频道分组页
  await page.evaluate(() => {
    window.location.hash = "#/lives";
  });
  await expect(page).toHaveURL(/#\/liveGroups$/);
  // 顶栏不再有页面标题；分组页标题由页面自身的 PageHeader 承担（用 heading 定位，避开侧栏同名链接）
  await expect(page.getByRole("heading", { name: "频道分组" })).toBeVisible();

  // 频道分组页：添加分组
  await clickNavLink(page, "频道分组");
  await page.getByRole("button", { name: "添加" }).click();
  await page.getByLabel("分组名称").fill("e2e自建直播组");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const groupItem = page.getByRole("row", { name: /e2e自建直播组/ });
  await expect(groupItem).toBeVisible();

  // 直播频道页：添加频道（默认未分组，不再弹窗选组）
  await clickNavLink(page, "直播频道");
  await page.getByRole("button", { name: "添加" }).click();
  await page.getByLabel("频道名称").fill("e2e频道甲");
  await page.getByLabel("播放线路").fill("http://localhost:3198/live-a.m3u8");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const channelItem = page.getByRole("row", { name: /e2e频道甲/ });
  await expect(channelItem).toBeVisible();
  await expect(channelItem.getByText("未分组")).toBeVisible();

  // 频道分组页编辑抽屉：搜索频道库把该频道加入分组
  await clickNavLink(page, "频道分组");
  await clickRowAction(page, groupItem, "编辑");
  const editDrawer = page.getByTestId("group-edit-drawer");
  await expect(editDrawer).toBeVisible();
  await editDrawer.getByTestId("open-add-channels").click();
  const addChannelView = editDrawer.getByTestId("channel-add-view");
  await expect(addChannelView).toBeVisible();
  await addChannelView.getByLabel("搜索频道库").fill("e2e频道甲");
  await addChannelView.getByRole("checkbox", { name: "选择频道 e2e频道甲" }).check();
  await editDrawer.getByTestId("channel-add-confirm").click();
  await expect(addChannelView).toBeHidden();
  await editDrawer.getByTestId("save-group-edit").click();
  await expect(editDrawer).toBeHidden();
  await expect(page.getByText(/已加入 1 个频道/)).toBeVisible();

  // 清理先前旅程残留的方案订阅成员，保证本旅程从空输出开始
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [], parseIds: [], liveMembers: [] },
  });
  // 频道入池不入方案 → live.txt 先不含
  const txt0 = await page.request.get("/api/config/live.txt");
  expect(await txt0.text()).not.toContain("e2e频道甲");

  // 加入订阅并作为方案成员 → live.txt 输出该频道；repo.json 的 lives 指向订阅地址
  const groupId = await page.evaluate(async () => {
    const body = (await (await fetch("/api/lives")).json()) as {
      items: Array<{ id: number; name: string }>;
    };
    return body.items.find((g) => g.name === "e2e自建直播组")!.id;
  });
  const created = await page.request.post("/api/live-subscriptions", {
    data: { name: "e2e方案订阅", slug: "e2e-lives-journey" },
  });
  const sub = (await created.json()) as { id: number };
  await page.request.put(`/api/live-subscriptions/${sub.id}/groups`, {
    data: { groupIds: [groupId] },
  });
  const withMembers = {
    siteIds: [] as number[],
    parseIds: [] as number[],
    // 频道组成员让 live.txt 输出频道；外链订阅成员让 repo.json 的 lives 指向订阅地址
    liveMembers: [
      { kind: "group" as const, id: groupId },
      { kind: "subscription" as const, id: sub.id, form: "external" as const },
    ],
  };
  await page.request.put("/api/profiles/default/members", { data: withMembers });
  const txt1 = await page.request.get("/api/config/live.txt");
  expect(txt1.status()).toBe(200);
  expect(await txt1.text()).toContain("e2e频道甲");
  const repo = (await (await page.request.get("/api/config/repo.json")).json()) as {
    lives: Array<{ type: number; url: string }>;
  };
  expect(repo.lives.length).toBeGreaterThan(0);
  expect(repo.lives.some((l) => l.url?.includes("/api/live/s/e2e-lives-journey.txt"))).toBe(true);

  // 移出成员 → live.txt 不再输出
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [], parseIds: [], liveMembers: [] },
  });
  const txt2 = await page.request.get("/api/config/live.txt");
  expect(await txt2.text()).not.toContain("e2e频道甲");

  // 恢复成员，再通过 API 导入一个新分组（页头导入入口已移除）
  await page.request.put("/api/profiles/default/members", { data: withMembers });
  const importRes = await page.request.post("/api/lives/import-txt", {
    data: { text: "e2e导入直播组,#genre#\ne2e导入频道,http://localhost:3198/live-b.m3u8" },
  });
  expect(importRes.ok()).toBe(true);
  // API 导入已直接落库；刷新当前频道分组页拉取最新列表
  await page.reload();

  // 新分组在频道分组页可见；新频道在直播频道页按名称搜索可见并展示所属分组
  const importedGroupItem = page.getByRole("row", { name: /e2e导入直播组/ });
  await expect(importedGroupItem).toBeVisible();
  await clickNavLink(page, "直播频道");
  await page.getByPlaceholder("按频道名称搜索").fill("e2e导入频道");
  const importedChannelItem = page.getByRole("row", { name: /e2e导入频道/ });
  await expect(importedChannelItem).toBeVisible();
  await expect(importedChannelItem.getByText("e2e导入直播组")).toBeVisible();

  // 频道分组页行操作「查看」以只读抽屉查看对应分组
  await clickNavLink(page, "频道分组");
  await clickRowAction(page, importedGroupItem, "查看");
  const viewDrawer = page.getByTestId("group-edit-drawer");
  await expect(viewDrawer).toBeVisible();
  await expect(viewDrawer).toHaveAttribute("data-mode", "view");
  await expect(viewDrawer).toContainText("e2e导入直播组");
  await expect(viewDrawer.getByTestId("open-add-channels")).toHaveCount(0);
  await expect(viewDrawer.getByTestId("save-group-edit")).toHaveCount(0);
  await viewDrawer.locator('[data-slot="sheet-close"]').click();
  await expect(viewDrawer).toBeHidden();

  // 批量导出所选 TXT 包含导入的分组（与方案成员无关，备份用途）
  await page.getByRole("checkbox", { name: "全选本页" }).check();
  await page
    .getByRole("toolbar", { name: /批量操作/ })
    .getByRole("button", { name: "导出所选" })
    .click();
  const exportPre = page.getByRole("dialog").locator("pre");
  await expect(exportPre).toContainText("e2e导入直播组");
});

test("频道分组/直播频道：勾选批量操作与导出格式选择", async ({ page }) => {
  await page.goto("/");
  await clickNavLink(page, "频道分组");

  // 建两个分组，供勾选与批量导出/删除
  for (const name of ["e2e批量组甲", "e2e批量组乙"]) {
    await page.getByRole("button", { name: "添加" }).click();
    await page.getByLabel("分组名称").fill(name);
    await page.getByRole("button", { name: /确\s*定/ }).click();
  }
  const rowA = page.getByRole("row", { name: /e2e批量组甲/ });
  const rowB = page.getByRole("row", { name: /e2e批量组乙/ });
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();
  await rowA.getByRole("checkbox").check();
  await rowB.getByRole("checkbox").check();

  const bulkBar = page.getByRole("toolbar", { name: /批量操作/ });
  await expect(bulkBar).toBeVisible();

  // 批量导出可切换格式，M3U 以 #EXTM3U 开头
  await bulkBar.getByRole("button", { name: "导出所选" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("pre")).toContainText("#genre#");
  await dialog.getByLabel("导出格式").click();
  await page.getByRole("option", { name: "M3U" }).click();
  await expect(dialog.locator("pre")).toContainText("#EXTM3U");
  await page.keyboard.press("Escape");

  // 批量删除分组
  await bulkBar.getByRole("button", { name: "批量删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "确定" }).click();
  await expect(rowA).toHaveCount(0);
  await expect(rowB).toHaveCount(0);
  await expect(bulkBar).toHaveCount(0);

  // 直播频道页：建频道并批量删除
  await clickNavLink(page, "直播频道");
  await page.getByRole("button", { name: "添加" }).click();
  await page.getByLabel("频道名称").fill("e2e批量频道");
  await page.getByLabel("播放线路").fill("http://localhost:3198/batch.m3u8");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const channelRow = page.getByRole("row", { name: /e2e批量频道/ });
  await expect(channelRow).toBeVisible();
  await channelRow.getByRole("checkbox").check();
  await page
    .getByRole("toolbar", { name: /批量操作/ })
    .getByRole("button", { name: "批量删除" })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "确定" }).click();
  await expect(channelRow).toHaveCount(0);
});
