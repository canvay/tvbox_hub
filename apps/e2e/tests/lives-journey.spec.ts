import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 直播频道/频道分组旅程：分组与频道分页维护 → 入默认方案成员 → live.txt 输出 → 移出成员不输出 → txt 导入导出
test("直播频道/频道分组旅程：分页维护、成员关系、live.txt 输出、txt 导入", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  // 旧「频道管理」路由兼容：#/lives 落到频道分组页
  await page.evaluate(() => {
    window.location.hash = "#/lives";
  });
  await expect(page).toHaveURL(/#\/liveGroups$/);
  // 顶栏不再有页面标题；分组页标题由页面自身的 CardTitle 承担
  await expect(page.getByText("频道分组", { exact: true })).toBeVisible();

  // 频道分组页：添加分组
  await page.getByRole("link", { name: "直播分组" }).click();
  await page.getByRole("button", { name: "添加分组" }).click();
  await page.getByLabel("分组名称").fill("e2e自建直播组");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const groupItem = page.getByRole("row", { name: /e2e自建直播组/ });
  await expect(groupItem).toBeVisible();

  // 直播频道页：添加频道（默认未分组，不再弹窗选组）
  await page.getByRole("link", { name: "直播频道" }).click();
  await page.getByRole("button", { name: "添加频道" }).click();
  await page.getByLabel("频道名称").fill("e2e频道甲");
  await page
    .getByLabel("线路 1 地址")
    .fill("http://localhost:3198/live-a.m3u8");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const channelItem = page.getByRole("row", { name: /e2e频道甲/ });
  await expect(channelItem).toBeVisible();
  await expect(channelItem.getByText("未分组")).toBeVisible();

  // 频道组详情页：从频道库把该频道加入分组（分组归属的唯一维护入口）
  await page.getByRole("link", { name: "直播分组" }).click();
  await groupItem.getByRole("button", { name: /编\s*辑/ }).click();
  await page.getByRole("button", { name: /从频道库添加/ }).click();
  await page.getByLabel("搜索频道库").fill("e2e频道甲");
  await page.getByLabel("添加 e2e频道甲").check();
  await page.getByRole("button", { name: /添加 1 个/ }).click();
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
  const repo = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as {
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

  // 恢复成员，然后回直播分组页 txt 导入一个新分组
  await page.request.put("/api/profiles/default/members", { data: withMembers });
  await page.getByRole("button", { name: "返回" }).click();
  await page.getByRole("button", { name: "导入 TXT" }).click();
  const txtModal = page.getByRole("dialog");
  await txtModal
    .getByPlaceholder(/央视频道/)
    .fill("e2e导入直播组,#genre#\ne2e导入频道,http://localhost:3198/live-b.m3u8");
  await txtModal.getByRole("button", { name: /导\s*入/ }).click();
  await expect(page.getByText(/导入完成：新建 1 个分组/)).toBeVisible();

  // 新分组在直播分组页可见，新频道在直播频道页按名称搜索可见（无分组筛选）
  const importedGroupItem = page.getByRole("row", { name: /e2e导入直播组/ });
  await expect(importedGroupItem).toBeVisible();
  await page.getByRole("link", { name: "直播频道" }).click();
  await page.getByPlaceholder("按频道名称搜索").fill("e2e导入频道");
  const importedChannelItem = page.getByRole("row", { name: /e2e导入频道/ });
  await expect(importedChannelItem).toBeVisible();
  // 点所属分组徽章跳转到对应频道组详情页（查看态）
  await importedChannelItem.getByRole("button", { name: /查看频道组/ }).click();
  await expect(page).toHaveURL(/#\/liveGroups\/\d+$/);
  await expect(page.getByText("频道组：e2e导入直播组")).toBeVisible();
  await expect(page.getByText("查看态")).toBeVisible();

  // 导出 TXT 包含全部内容（与方案成员无关，备份用途）
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "直播分组" }).click();
  await page.getByRole("button", { name: "导出 TXT" }).click();
  const exportPre = page.locator("pre");
  await expect(exportPre).toContainText("e2e导入直播组");
});
