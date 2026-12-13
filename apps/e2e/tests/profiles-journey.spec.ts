import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 方案旅程：默认只读 → 编辑态从选项库搜索添加站点/flags → 输出一致 →
// 逐条移除成员 → JSON 弹窗 → 删除方案地址失效
test("方案旅程：只读、搜索添加、输出一致、JSON 弹窗、删除", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  // 准备：两个站点打同一个标签（这里走 API 省步骤）
  const mkSite = async (name: string) => {
    const res = await page.request.post("/api/sites", {
      data: {
        name,
        type: 1,
        url: `https://${name}.example.com/api.php/provide/vod`,
        tags: ["e2e方案标签"],
      },
    });
    expect(res.status()).toBe(201);
    return (await res.json()) as { id: number };
  };
  await mkSite("e2e方案站甲");
  await mkSite("e2e方案站乙");

  // 进入方案页，新建方案
  await page.getByRole("link", { name: "方案" }).click();
  await page.getByRole("button", { name: "新建方案" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("方案名称").fill("e2e方案");
  await dialog.getByLabel(/slug/).fill("e2e-plan");
  await dialog.getByRole("button", { name: "创建" }).click();

  // 默认只读：只展示方案名与编辑按钮，不展示全量复选框
  await expect(page.getByTestId("profile-name-view")).toHaveText("e2e方案");
  await expect(page.getByTestId("edit-profile")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /选择 e2e方案站/ })).toHaveCount(0);

  // 进入编辑：通过「添加」弹窗从选项库搜索并勾选两个站点
  await page.getByTestId("edit-profile").click();
  await page.getByRole("button", { name: "添加站点成员" }).click();
  const siteDialog = page.getByRole("dialog");
  await siteDialog.getByTestId("add-options-search").fill("e2e方案站");
  await siteDialog.getByRole("checkbox", { name: "选择 e2e方案站甲" }).click();
  await siteDialog.getByRole("checkbox", { name: "选择 e2e方案站乙" }).click();
  await siteDialog.getByTestId("add-options-confirm").click();
  await expect(page.getByRole("button", { name: "移除 e2e方案站甲" })).toBeVisible();
  await expect(page.getByRole("button", { name: "移除 e2e方案站乙" })).toBeVisible();

  // flags：同样通过添加弹窗搜索 youku（池预置）
  await page.getByRole("button", { name: "添加 flags" }).click();
  const flagDialog = page.getByRole("dialog");
  await flagDialog.getByTestId("add-options-search").fill("youku");
  await flagDialog.getByRole("checkbox", { name: "选择 youku" }).click();
  await flagDialog.getByTestId("add-options-confirm").click();
  await expect(page.getByRole("button", { name: "移除 youku" })).toBeVisible();

  // 保存 → 输出地址内容与勾选一致，并回到只读
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案已保存")).toBeVisible();
  await expect(page.getByTestId("profile-name-view")).toBeVisible();

  const cfg1 = (await (
    await page.request.get("/api/config/p/e2e-plan.json")
  ).json()) as { sites: Array<{ name: string }>; flags: string[] };
  // 注意：JS sort 按 Unicode 码点，乙(U+4E59) < 甲(U+7532)
  expect(cfg1.sites.map((s) => s.name).sort()).toEqual(["e2e方案站乙", "e2e方案站甲"]);
  expect(cfg1.flags).toEqual(["youku"]);

  // 移出一个站点成员 → 输出立即排除
  await page.getByTestId("edit-profile").click();
  await page.getByRole("button", { name: "移除 e2e方案站甲" }).click();
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案已保存").nth(1)).toBeVisible();
  const cfg2 = (await (
    await page.request.get("/api/config/p/e2e-plan.json")
  ).json()) as { sites: Array<{ name: string }> };
  expect(cfg2.sites.map((s) => s.name)).toEqual(["e2e方案站乙"]);

  // 方案页行内 JSON 弹窗（票 24，原配置预览页并入）：查看 e2e方案 的输出
  const planRow = page
    .locator("main")
    .getByRole("listitem")
    .filter({ hasText: "/api/config/p/e2e-plan.json" });
  await planRow.getByRole("button", { name: /查看.*配置 JSON/ }).click();
  const jsonDialog = page.getByRole("dialog");
  await expect(jsonDialog.getByText(/当前 1 个站点/)).toBeVisible();
  const previewJson = await jsonDialog.getByTestId("config-json").innerText();
  expect(previewJson).toContain("e2e方案站乙");
  // 弹窗内展示输出地址
  await expect(jsonDialog.getByText("/api/config/p/e2e-plan.json")).toBeVisible();
  await jsonDialog.getByRole("button", { name: "复制" }).click();
  await expect(page.getByText("配置地址已复制")).toBeVisible();
  await page.keyboard.press("Escape");

  // 删除方案 → 成员关系随之清除，配置地址立即失效
  await planRow.getByRole("button", { name: "删除" }).click();
  await page.getByRole("button", { name: "确定" }).click();
  await expect(page.getByText("方案已删除")).toBeVisible();
  expect((await page.request.get("/api/config/p/e2e-plan.json")).status()).toBe(404);
});
