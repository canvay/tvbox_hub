import { clickNavLink } from "./nav";
import { test, expect } from "@playwright/test";

// 多池维护与方案编辑长旅程在分片并行时较长，放宽默认 30s 超时
test.setTimeout(60_000);

// 设置项池旅程：解析标记标签新增/壁纸/spider 弹窗新增 → 方案编辑器可见 → 引用提示 → 删除后引用清空
test("设置项池旅程：三池维护（flags 在视频解析页）、方案编辑器可见、引用提示与清理", async ({
  page,
}) => {
  await page.goto("/");

  // 视频解析页「解析标记」Tab：输入框填写 → 新增标记，标签出现
  await clickNavLink(page, "视频解析");
  await page.getByRole("button", { name: "解析标记" }).click();
  await page.getByLabel("新增标记").fill("e2e池flag2");
  await page.getByRole("button", { name: "新增标记" }).click();
  const flagTag = page.locator("main").getByText("e2e池flag2", { exact: true });
  await expect(flagTag).toBeVisible();

  const addDialog = page.getByRole("dialog");

  // 壁纸页：弹窗新增
  await page.getByRole("link", { name: "壁纸" }).click();
  await page.getByRole("button", { name: "添加" }).click();
  await addDialog.getByLabel("壁纸名称").fill("e2e池壁纸");
  await addDialog.getByLabel("壁纸地址").fill("https://img.example.com/e2e.jpg");
  await addDialog.getByRole("button", { name: "确定" }).click();
  await expect(
    page.locator("main").getByRole("listitem").filter({ hasText: "e2e池壁纸" }),
  ).toBeVisible();

  // Jar 包页：弹窗新增带 ;md5; 后缀的地址，md5 自动拆出独立字段
  await clickNavLink(page, "爬虫包");
  await page.getByRole("button", { name: "添加" }).click();
  await addDialog.getByLabel("爬虫包名称").fill("e2e池爬虫");
  await addDialog
    .getByLabel("爬虫包地址")
    .fill("https://jar.example.com/e2e.jar;md5;0123456789abcdef0123456789abcdef");
  await addDialog.getByRole("button", { name: "确定" }).click();
  // #213：md5 列默认隐藏，视图菜单开启后校验列头与值
  await page.getByRole("button", { name: "视图" }).click();
  await page.getByRole("menuitemcheckbox", { name: "md5", exact: true }).click();
  await page.keyboard.press("Escape");
  // Jar 包页改为表格：列头齐全，条目落在表格行里
  const jarTable = page.locator("main table");
  for (const header of ["名称", "地址", "md5", "接口", "健康状态"]) {
    await expect(jarTable.getByRole("columnheader", { name: header })).toBeVisible();
  }
  const jarRow = jarTable.getByRole("row").filter({ hasText: "e2e池爬虫" });
  await expect(jarRow).toBeVisible();
  await expect(jarRow).toContainText("0123456789abcdef0123456789abcdef");
  await expect(jarRow.getByRole("cell").nth(4)).toHaveText("0");
  // 卡片横向撑满：表格宽度明显超过旧的 max-w-3xl（768px）
  const jarTableBox = await jarTable.boundingBox();
  expect(jarTableBox!.width).toBeGreaterThan(900);

  // 操作列「查看接口」：先给该包绑一条 Java 接口，再点按钮校验弹窗内容
  const listJar = (await (await page.request.get("/api/settings-pools")).json()) as {
    spiderJars: Array<{ id: number; name: string }>;
  };
  const listJarId = listJar.spiderJars.find((j) => j.name === "e2e池爬虫")!.id;
  const javaRes = await page.request.post("/api/sites", {
    data: {
      name: "e2e包内接口",
      type: 3,
      url: "csp_E2E_POOL",
      spiderType: "java",
      jarId: listJarId,
    },
  });
  expect(javaRes.status()).toBe(201);
  await page.getByRole("button", { name: "查看 e2e池爬虫 包含的接口" }).click();
  const viewDialog = page.getByRole("dialog");
  await expect(viewDialog.getByText("e2e包内接口")).toBeVisible();
  await expect(viewDialog.getByText("csp_E2E_POOL")).toBeVisible();
  await viewDialog.getByRole("button", { name: "关闭" }).click();

  // 方案编辑态能看到三池新条目（只读态不展示勾选项，先点编辑）
  await clickNavLink(page, "配置接口");
  await expect(page.getByText(/方案详情：/)).toBeVisible();
  await page.getByTestId("edit-profile").click();
  await expect(page.getByText(/编辑方案：/)).toBeVisible();
  await page.getByRole("tab", { name: "影视站点" }).click();
  await page.getByLabel("爬虫包（单选，可不设）").click();
  await expect(page.getByRole("option", { name: "e2e池爬虫" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "视频解析" }).click();
  await expect(page.getByRole("checkbox", { name: "e2e池flag2" })).toBeVisible();
  await page.getByRole("tab", { name: "外观与系统" }).click();
  await page.getByTestId("open-wallpaper-picker").click();
  const wallpaperPicker = page.getByTestId("wallpaper-picker-drawer");
  await expect(wallpaperPicker.getByText("e2e池壁纸", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(wallpaperPicker).toBeHidden();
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

  // 回到视频解析页「解析标记」Tab：删除被引用标签 → 删除确认弹窗提示引用方案 → 确认后引用清空
  await clickNavLink(page, "视频解析");
  await page.getByRole("button", { name: "解析标记" }).click();
  await page.getByRole("button", { name: "删除标记 e2e池flag2" }).click();
  await expect(page.getByText(/它正被 方案-e2e-pool-plan 引用/)).toBeVisible();
  await page.getByRole("button", { name: "确定" }).click();
  await expect(page.getByRole("button", { name: "删除标记 e2e池flag2" })).toHaveCount(0);

  const members = (await (
    await page.request.get(`/api/profiles/${profile.id}/members`)
  ).json()) as { flagValues: string[] };
  expect(members.flagValues).toEqual([]);
  await page.request.delete(`/api/profiles/${profile.id}`);
});
