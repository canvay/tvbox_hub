import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 直播源旅程：添加分组与频道 → 入默认方案成员 → live.txt 输出 → 移出成员不输出 → txt 导入
test("直播源旅程：分组频道维护、成员关系、live.txt 输出、txt 导入", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  await page.getByRole("link", { name: "频道管理" }).click();

  // 添加分组（断言限定左侧列表，避免与右侧卡片标题 strict mode 冲突）
  await page.getByRole("button", { name: "添加分组" }).click();
  await page.getByLabel("分组名称").fill("e2e自建直播组");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const groupItem = page.locator("li", { hasText: "e2e自建直播组" });
  await expect(groupItem).toBeVisible();
  await groupItem.click();

  // 添加频道
  await page.getByRole("button", { name: "添加频道" }).click();
  await page.getByLabel("频道名称").fill("e2e频道甲");
  await page
    .getByLabel(/播放线路/)
    .fill("http://localhost:3198/live-a.m3u8");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const channelItem = page.locator("li", { hasText: "e2e频道甲" });
  await expect(channelItem).toBeVisible();

  // 清理先前旅程残留的方案订阅成员，保证本旅程从空输出开始
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [], channelIds: [], parseIds: [], subscriptionIds: [] },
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
    channelIds: [] as number[],
    parseIds: [] as number[],
    subscriptionIds: [sub.id],
    subscriptionForms: { [sub.id]: "external" as const },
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
  expect(repo.lives[0]!.url).toContain("/api/live/s/e2e-lives-journey.txt");

  // 移出成员 → live.txt 不再输出
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [], channelIds: [], parseIds: [], subscriptionIds: [] },
  });
  const txt2 = await page.request.get("/api/config/live.txt");
  expect(await txt2.text()).not.toContain("e2e频道甲");

  // 恢复成员，然后 txt 导入一个新分组
  await page.request.put("/api/profiles/default/members", { data: withMembers });
  await page.getByRole("button", { name: "导入 TXT" }).click();
  const txtModal = page.getByRole("dialog");
  await txtModal
    .getByPlaceholder(/央视频道/)
    .fill("e2e导入直播组,#genre#\ne2e导入频道,http://localhost:3198/live-b.m3u8");
  await txtModal.getByRole("button", { name: /导\s*入/ }).click();
  await expect(page.getByText(/导入完成：新建 1 个分组/)).toBeVisible();

  // 新分组与频道可选中查看
  const importedGroupItem = page.locator("li", { hasText: "e2e导入直播组" });
  await importedGroupItem.click();
  const importedChannelItem = page.locator("li", { hasText: "e2e导入频道" });
  await expect(importedChannelItem).toBeVisible();

  // 导出 TXT 包含全部内容（与方案成员无关，备份用途）
  await page.getByRole("button", { name: "导出 TXT" }).click();
  const exportPre = page.locator("pre");
  await expect(exportPre).toContainText("e2e导入直播组");
});
