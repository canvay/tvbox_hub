import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 方案旅程：准备分组站点 → 新建方案 → 按组勾选成员 → 输出地址内容一致 →
// flags 搭配 → 移出成员 → 预览页方案选择器 → 删除方案地址失效
test("方案旅程：新建方案、按组勾选、输出一致、JSON 弹窗、删除", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  // 准备：分组 + 两个站点入组（分组管理 UI 已在站点页，这里走 API 省步骤）
  const groupRes = await page.request.post("/api/site-groups", {
    data: { name: "e2e方案分组" },
  });
  expect(groupRes.status()).toBe(201);
  const group = (await groupRes.json()) as { id: number };
  const mkSite = async (name: string) => {
    const res = await page.request.post("/api/sites", {
      data: { name, type: 1, url: `https://${name}.example.com/api.php/provide/vod` },
    });
    expect(res.status()).toBe(201);
    return (await res.json()) as { id: number };
  };
  const a = await mkSite("e2e方案站甲");
  const b = await mkSite("e2e方案站乙");
  await page.request.put(`/api/sites/${a.id}`, { data: { groupId: group.id } });
  await page.request.put(`/api/sites/${b.id}`, { data: { groupId: group.id } });

  // 进入方案页，新建方案
  await page.getByRole("link", { name: "方案" }).click();
  await page.getByRole("button", { name: "新建方案" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("方案名称").fill("e2e方案");
  await dialog.getByLabel(/slug/).fill("e2e-plan");
  await dialog.getByRole("button", { name: "创建" }).click();
  await expect(page.getByText("编辑方案：e2e方案")).toBeVisible();

  // 按组批量勾选：分组全选 → 组内两站全选
  await page.getByRole("checkbox", { name: "全选分组：e2e方案分组" }).click();
  await expect(page.getByRole("checkbox", { name: "选择 e2e方案站甲" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "选择 e2e方案站乙" })).toBeChecked();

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

  // 移出一个站点成员 → 输出立即排除
  await page.getByRole("checkbox", { name: "选择 e2e方案站甲" }).click();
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
  await page.getByRole("link", { name: "方案" }).click();
  await page.getByRole("button", { name: "删除" }).click();
  await page.getByRole("button", { name: "确定" }).click();
  await expect(page.getByText("方案已删除")).toBeVisible();
  expect((await page.request.get("/api/config/p/e2e-plan.json")).status()).toBe(404);
});
