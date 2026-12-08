import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 直播源旅程：添加分组与频道 → live.txt 公开输出 → 停用后不再输出 → txt 导入
test("直播源旅程：分组频道维护、live.txt 输出、停用生效、txt 导入", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  await page.getByRole("menuitem", { name: "直播源" }).click();

  // 添加分组（断言限定左侧列表，避免与右侧卡片标题 strict mode 冲突）
  await page.getByRole("button", { name: "添加分组" }).click();
  await page.getByLabel("分组名称").fill("e2e直播组");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const groupItem = page.locator(".ant-list-item", { hasText: "e2e直播组" });
  await expect(groupItem).toBeVisible();

  // 添加频道
  await page.getByRole("button", { name: "添加频道" }).click();
  await page.getByLabel("频道名称").fill("e2e频道甲");
  await page
    .getByLabel(/播放地址/)
    .fill("http://localhost:3198/live-a.m3u8");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const channelItem = page.locator(".ant-list-item", { hasText: "e2e频道甲" });
  await expect(channelItem).toBeVisible();

  // live.txt 公开输出该频道
  const txt1 = await request.get("/api/config/live.txt");
  expect(txt1.status()).toBe(200);
  expect(await txt1.text()).toContain("e2e频道甲");
  // repo.json 的 lives 指向 live.txt
  const repo = (await (await request.get("/api/config/repo.json")).json()) as {
    lives: Array<{ type: number; url: string }>;
  };
  expect(repo.lives.length).toBeGreaterThan(0);
  expect(repo.lives[0]!.url).toContain("/api/config/live.txt");

  // 停用频道 → live.txt 不再输出
  await channelItem.getByRole("switch").click();
  await expect(channelItem.getByRole("switch")).not.toBeChecked();
  const txt2 = await request.get("/api/config/live.txt");
  expect(await txt2.text()).not.toContain("e2e频道甲");

  // 恢复启用，然后 txt 导入一个新分组
  await channelItem.getByRole("switch").click();
  await page.getByRole("button", { name: "导入 TXT" }).click();
  const txtModal = page.getByRole("dialog");
  await txtModal
    .getByPlaceholder(/央视频道/)
    .fill("e2e导入直播组,#genre#\ne2e导入频道,http://localhost:3198/live-b.m3u8");
  await txtModal.getByRole("button", { name: /导\s*入/ }).click();
  await expect(page.getByText(/导入完成：新建 1 个分组/)).toBeVisible();

  // 新分组与频道可选中查看
  const importedGroupItem = page.locator(".ant-list-item", { hasText: "e2e导入直播组" });
  await importedGroupItem.click();
  const importedChannelItem = page.locator(".ant-list-item", { hasText: "e2e导入频道" });
  await expect(importedChannelItem).toBeVisible();

  // 导出 TXT 包含全部内容（含停用）
  await page.getByRole("button", { name: "导出 TXT" }).click();
  const exportPre = page.locator("pre");
  await expect(exportPre).toContainText("e2e导入直播组");
});
