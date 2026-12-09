import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 设置项池旅程：新增 flags/壁纸/spider → 方案编辑器可见 → 引用提示 → 删除后引用清空
test("设置项池旅程：三池维护、方案编辑器可见、引用提示与清理", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  await page.getByRole("link", { name: "配置设置" }).click();

  // flags：新增 → 改名
  await page.getByLabel("新增 flag").fill("e2e池flag");
  await page
    .locator("form")
    .filter({ has: page.locator("#flag-new-value") })
    .getByRole("button", { name: "添加" })
    .click();
  const flagRow = page.locator("main").getByRole("listitem").filter({ hasText: "e2e池flag" });
  await expect(flagRow).toBeVisible();
  await expect(flagRow.getByText("未被方案引用")).toBeVisible();

  await flagRow.getByRole("button", { name: "编辑 flag e2e池flag" }).click();
  const editDialog = page.getByRole("dialog");
  await editDialog.getByLabel("flag 值").fill("e2e池flag2");
  await editDialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("e2e池flag2")).toBeVisible();

  // 壁纸：新增
  await page.getByLabel("壁纸名称").fill("e2e池壁纸");
  await page.getByLabel("壁纸地址").fill("https://img.example.com/e2e.jpg");
  await page
    .locator("form")
    .filter({ has: page.locator("#wp-new-url") })
    .getByRole("button", { name: "添加" })
    .click();
  await expect(page.locator("main").getByRole("listitem").filter({ hasText: "e2e池壁纸" })).toBeVisible();

  // spider jar：新增
  await page.getByLabel("Spider 名称").fill("e2e池爬虫");
  await page.getByLabel("Spider 地址").fill("https://jar.example.com/e2e.jar");
  await page
    .locator("form")
    .filter({ has: page.locator("#jar-new-url") })
    .getByRole("button", { name: "添加" })
    .click();
  await expect(page.locator("main").getByRole("listitem").filter({ hasText: "e2e池爬虫" })).toBeVisible();

  // 方案编辑器能看到三池新条目
  await page.getByRole("link", { name: "配置管理" }).click();
  await expect(page.getByRole("checkbox", { name: "e2e池flag2" })).toBeVisible();
  await page.getByLabel("壁纸（单选，可不设）").click();
  await expect(page.getByRole("option", { name: "e2e池壁纸" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Spider jar（单选，可不设）").click();
  await expect(page.getByRole("option", { name: "e2e池爬虫" })).toBeVisible();
  await page.keyboard.press("Escape");

  // 造一个引用该 flag 的方案，用于删除提示
  const profileRes = await page.request.post("/api/profiles", {
    data: { name: "方案-e2e-pool-plan", slug: "e2e-pool-plan" },
  });
  expect(profileRes.status()).toBe(201);
  const profile = (await profileRes.json()) as { id: number };
  await page.request.put(`/api/profiles/${profile.id}`, {
    data: { flagValues: ["e2e池flag2"] },
  });

  // 回到配置设置：删除被引用条目 → 提示引用方案 → 确认后引用清空
  await page.getByRole("link", { name: "配置设置" }).click();
  const flagRow2 = page.locator("main").getByRole("listitem").filter({ hasText: "e2e池flag2" });
  await expect(flagRow2.getByText(/被以下方案引用：方案-e2e-pool-plan/)).toBeVisible();
  await flagRow2.getByRole("button", { name: "删除 flag e2e池flag2" }).click();
  await expect(page.getByText(/它正被 方案-e2e-pool-plan 引用/)).toBeVisible();
  await page.getByRole("button", { name: "确定" }).click();
  await expect(page.locator("main").getByRole("listitem").filter({ hasText: "e2e池flag2" })).toHaveCount(0);

  const members = (await (
    await page.request.get(`/api/profiles/${profile.id}/members`)
  ).json()) as { flagValues: string[] };
  expect(members.flagValues).toEqual([]);
});
