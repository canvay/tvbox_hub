import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 设置项池旅程：头部「添加」弹窗新增 flags/壁纸/spider → 方案编辑器可见 → 引用提示 → 删除后引用清空
test("设置项池旅程：三池三页维护、方案编辑器可见、引用提示与清理", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  // Flags 页：头部「添加」打开弹窗 → 填写 → 确定，列表出现新条目
  await page.getByRole("link", { name: "Flags" }).click();
  await page.getByRole("button", { name: "添加" }).click();
  const addDialog = page.getByRole("dialog");
  await expect(addDialog.getByText("新增 flag")).toBeVisible();
  await addDialog.getByLabel("新增 flag").fill("e2e池flag");
  await addDialog.getByRole("button", { name: "确定" }).click();
  const flagRow = page.locator("main").getByRole("listitem").filter({ hasText: "e2e池flag" });
  await expect(flagRow).toBeVisible();

  await flagRow.getByRole("button", { name: "编辑 flag e2e池flag" }).click();
  const editDialog = page.getByRole("dialog");
  await editDialog.getByLabel("flag 值").fill("e2e池flag2");
  await editDialog.getByRole("button", { name: "确定" }).click();
  await expect(page.getByText("e2e池flag2")).toBeVisible();

  // 壁纸页：弹窗新增
  await page.getByRole("link", { name: "壁纸" }).click();
  await page.getByRole("button", { name: "添加" }).click();
  await addDialog.getByLabel("壁纸名称").fill("e2e池壁纸");
  await addDialog.getByLabel("壁纸地址").fill("https://img.example.com/e2e.jpg");
  await addDialog.getByRole("button", { name: "确定" }).click();
  await expect(page.locator("main").getByRole("listitem").filter({ hasText: "e2e池壁纸" })).toBeVisible();

  // Jar 包页：弹窗新增带 ;md5; 后缀的地址，md5 自动拆出独立字段
  await page.getByRole("link", { name: "Spider Jar" }).click();
  await page.getByRole("button", { name: "添加" }).click();
  await addDialog.getByLabel("Spider 名称").fill("e2e池爬虫");
  await addDialog
    .getByLabel("Spider 地址")
    .fill("https://jar.example.com/e2e.jar;md5;0123456789abcdef0123456789abcdef");
  await addDialog.getByRole("button", { name: "确定" }).click();
  // Jar 包页改为表格：列头齐全，条目落在表格行里
  const jarTable = page.locator("main table");
  for (const header of ["标题", "地址", "md5", "接口", "操作"]) {
    await expect(jarTable.getByRole("columnheader", { name: header })).toBeVisible();
  }
  const jarRow = jarTable.getByRole("row").filter({ hasText: "e2e池爬虫" });
  await expect(jarRow).toBeVisible();
  await expect(jarRow).toContainText("0123456789abcdef0123456789abcdef");
  await expect(jarRow.getByRole("cell").nth(3)).toHaveText("0");
  // 卡片横向撑满：表格宽度明显超过旧的 max-w-3xl（768px）
  const jarTableBox = await jarTable.boundingBox();
  expect(jarTableBox!.width).toBeGreaterThan(900);

  // 操作列「查看接口」：先给该包绑一条 Java 接口，再点按钮校验弹窗内容
  const listJar = (await (await page.request.get("/api/settings-pools")).json()) as {
    spiderJars: Array<{ id: number; name: string }>;
  };
  const listJarId = listJar.spiderJars.find((j) => j.name === "e2e池爬虫")!.id;
  const javaRes = await page.request.post("/api/sites", {
    data: { name: "e2e包内接口", type: 3, url: "csp_E2E_POOL", spiderType: "java", jarId: listJarId },
  });
  expect(javaRes.status()).toBe(201);
  await page.getByRole("button", { name: "查看 e2e池爬虫 包含的接口" }).click();
  const viewDialog = page.getByRole("dialog");
  await expect(viewDialog.getByText("e2e包内接口")).toBeVisible();
  await expect(viewDialog.getByText("csp_E2E_POOL")).toBeVisible();
  await viewDialog.getByRole("button", { name: "关闭" }).click();

  // 方案编辑态能看到三池新条目（只读态不展示勾选项，先点编辑）
  await page.getByRole("link", { name: "接口方案", exact: true }).click();
  await page.getByTestId("edit-profile").click();
  await expect(page.getByRole("checkbox", { name: "e2e池flag2" })).toBeVisible();
  await page.getByLabel("壁纸（单选，可不设）").click();
  await expect(page.getByRole("option", { name: "e2e池壁纸" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Spider jar（单选，可不设）").click();
  await expect(page.getByRole("option", { name: "e2e池爬虫" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("cancel-edit").click();

  // 造一个引用该 flag 的方案，用于删除提示
  const profileRes = await page.request.post("/api/profiles", {
    data: { name: "方案-e2e-pool-plan", slug: "e2e-pool-plan" },
  });
  expect(profileRes.status()).toBe(201);
  const profile = (await profileRes.json()) as { id: number };
  await page.request.put(`/api/profiles/${profile.id}`, {
    data: { flagValues: ["e2e池flag2"] },
  });

  // 回到 Flags 页：删除被引用条目 → 删除确认弹窗提示引用方案 → 确认后引用清空
  await page.getByRole("link", { name: "Flags" }).click();
  const flagRow2 = page.locator("main").getByRole("listitem").filter({ hasText: "e2e池flag2" });
  await flagRow2.getByRole("button", { name: "删除 flag e2e池flag2" }).click();
  await expect(page.getByText(/它正被 方案-e2e-pool-plan 引用/)).toBeVisible();
  await page.getByRole("button", { name: "确定" }).click();
  await expect(page.locator("main").getByRole("listitem").filter({ hasText: "e2e池flag2" })).toHaveCount(0);

  const members = (await (
    await page.request.get(`/api/profiles/${profile.id}/members`)
  ).json()) as { flagValues: string[] };
  expect(members.flagValues).toEqual([]);
});
