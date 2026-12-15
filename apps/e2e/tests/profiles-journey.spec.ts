import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 方案旅程：准备带标签站点 → 新建方案 → 按标签勾选成员 → 输出地址内容一致 →
// flags 搭配 → 移出成员 → 预览页方案选择器 → 删除方案地址失效
test("方案旅程：新建方案、按标签勾选、输出一致、JSON 弹窗、删除", async ({ page }) => {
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
  // 新建后为只读态，点「编辑」进入勾选
  await expect(page.getByText("方案详情：e2e方案")).toBeVisible();
  await expect(page.getByTestId("profile-name-view")).toHaveText("e2e方案");
  await page.getByTestId("edit-profile").click();
  await expect(page.getByText("编辑方案：e2e方案")).toBeVisible();

  // 扁平站点列表：按标签筛选结果全选 → 两站全选
  await page.getByRole("button", { name: "标签筛选" }).click();
  await page.getByRole("checkbox", { name: "选择标签 e2e方案标签" }).click();
  await page.getByRole("button", { name: "全选筛选结果" }).click();
  await expect(page.getByRole("checkbox", { name: "选择 e2e方案站甲" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "选择 e2e方案站乙" })).toBeChecked();
  // 只有勾选框与名称可切换：点地址区域不应取消勾选
  const row甲 = page.getByRole("checkbox", { name: "选择 e2e方案站甲" }).locator("xpath=../..");
  await row甲.getByText(/e2e方案站甲\.example\.com/).click();
  await expect(page.getByRole("checkbox", { name: "选择 e2e方案站甲" })).toBeChecked();

  // flags 搭配：勾选 youku（池预置）
  await page.locator("#flag-youku").click();

  // 保存 → 输出地址内容与勾选一致
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案已保存")).toBeVisible();

  const cfg1 = (await (
    await page.request.get("/api/config/p/e2e-plan.json")
  ).json()) as { sites: Array<{ name: string }>; flags: string[] };
  // 注意：JS sort 按 Unicode 码点，乙(U+4E59) < 甲(U+7532)
  expect(cfg1.sites.map((s) => s.name).sort()).toEqual(["e2e方案站乙", "e2e方案站甲"]);
  expect(cfg1.flags).toEqual(["youku"]);

  // 站点排序：在原站点列表中把第 2 项拖到第 1 项，输出顺序随之对调
  const before = cfg1.sites.map((s) => s.name);
  await page.getByTestId("edit-profile").click();
  const handle = page.getByLabel(`拖动排序 ${before[1]}`);
  const targetRow = page.getByRole("checkbox", { name: `选择 ${before[0]}` }).locator("xpath=../..");
  const from = await handle.boundingBox();
  const to = await targetRow.boundingBox();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "保存方案" }).click();
  // 回到只读态意味着两个保存请求都已返回，避免与配置读取竞态
  await expect(page.getByText("方案详情：e2e方案")).toBeVisible();
  const reordered = (await (
    await page.request.get("/api/config/p/e2e-plan.json")
  ).json()) as { sites: Array<{ name: string }> };
  expect(reordered.sites.map((s) => s.name)).toEqual([
    before[1],
    before[0],
    ...before.slice(2),
  ]);

  // 移出一个站点成员 → 输出立即排除（保存后回到只读，需再次进入编辑）
  await page.getByTestId("edit-profile").click();
  await page.getByRole("checkbox", { name: "选择 e2e方案站甲" }).click();
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案详情：e2e方案")).toBeVisible();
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
  await page.getByRole("link", { name: "方案" }).click();
  await page.getByRole("button", { name: "删除" }).click();
  await page.getByRole("button", { name: "确定" }).click();
  await expect(page.getByText("方案已删除")).toBeVisible();
  expect((await page.request.get("/api/config/p/e2e-plan.json")).status()).toBe(404);
});

test("方案编辑站点区：扁平列表、筛选与分页", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  // 等登录完成再发 API 请求：登录后 cookie 才写入，否则首个请求可能撞上竞态拿到 401
  await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();

  const createdIds: number[] = [];
  for (let i = 1; i <= 21; i++) {
    const name = `e2e分页站${String(i).padStart(2, "0")}`;
    const res = await page.request.post("/api/sites", {
      data: { name, type: 1, url: `https://${name}.example.com/api.php/provide/vod` },
    });
    expect(res.status()).toBe(201);
    createdIds.push(((await res.json()) as { id: number }).id);
  }
  try {
    await page.getByRole("link", { name: "方案" }).click();
    await page.getByRole("button", { name: "新建方案" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("方案名称").fill("e2e分页方案");
    await dialog.getByLabel(/slug/).fill("e2e-page-plan");
    await dialog.getByRole("button", { name: "创建" }).click();
    await expect(page.getByText("方案详情：e2e分页方案")).toBeVisible();
    await page.getByTestId("edit-profile").click();

    // 21 个站点 → 默认 20 条/页，分页条出现
    await expect(page.getByLabel("每页条数")).toBeVisible();
    await page.getByRole("button", { name: "下一页" }).click();
    await expect(page.getByText(/第 2\/2 页/)).toBeVisible();

    // 全选筛选结果：跨页把所有匹配站点都勾上
    await page.getByRole("button", { name: "全选筛选结果" }).click();
    await expect(page.getByRole("checkbox", { name: "选择 e2e分页站01" })).toBeChecked();

    // 搜索过滤后只剩一条，分页条消失；反选筛选结果取消该条
    const siteFilter = page.getByLabel("站点筛选");
    await siteFilter.fill("e2e分页站01");
    await expect(page.getByLabel("每页条数")).toHaveCount(0);
    await page.getByRole("button", { name: "反选筛选结果" }).click();
    await expect(page.getByRole("checkbox", { name: "选择 e2e分页站01" })).not.toBeChecked();
    await siteFilter.fill("");

    // 回到只读并删除方案
    await page.getByTestId("cancel-edit").click();
    await page.getByRole("button", { name: "删除" }).click();
    await page.getByRole("button", { name: "确定" }).click();
    await expect(page.getByText("方案已删除")).toBeVisible();
  } finally {
    for (const id of createdIds) await page.request.delete(`/api/sites/${id}`);
  }
});
