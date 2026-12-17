import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

const SITE_NAME = "e2e配置预览站";

test("配置端点无需鉴权，直接返回合法单仓 JSON", async ({ request }) => {
  const res = await request.get("/api/config/repo.json");
  expect(res.status()).toBe(200);
  const cfg = await res.json();
  expect(cfg.spider).toBe("");
  expect(Array.isArray(cfg.sites)).toBe(true);
  expect(Array.isArray(cfg.flags)).toBe(true);
  expect(cfg.flags.length).toBeGreaterThan(0);
});

test("方案页 JSON 查看：添加站点并加入默认方案后，JSON 中出现该站点", async ({ page }) => {
  // 登录
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  // 添加一个站点
  await page.getByRole("link", { name: "影视接口", exact: true }).click();
  await page.getByRole("button", { name: "添加接口" }).click();
  await page.getByLabel("名称").fill(SITE_NAME);
  await page
    .getByLabel("接口地址")
    .fill("https://cfg.example.com/api.php/provide/vod");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: new RegExp(SITE_NAME) })).toBeVisible();

  // 加入默认方案成员（成员语义：入池不入方案，需显式加入）
  const siteId = await page.evaluate(async () => {
    const res = await fetch("/api/sites");
    const body = (await res.json()) as { items: Array<{ id: number; name: string }> };
    return body.items.find((s) => s.name === "e2e配置预览站")!.id;
  });
  const members = (await (
    await page.request.get("/api/profiles/default/members")
  ).json()) as { siteIds: number[] };
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [...members.siteIds, siteId], channelIds: [], parseIds: [] },
  });

  // 方案页行内 JSON 弹窗（票 24，原配置预览页并入）：查看默认方案输出
  // （串行旅程共用同一临时库，站点计数不固定，只断言格式）
  await page.getByRole("link", { name: "接口方案", exact: true }).click();
  const defaultRow = page
    .locator("main")
    .getByRole("listitem")
    .filter({ hasText: "/api/config/repo.json" });
  await defaultRow.getByRole("button", { name: /查看.*配置 JSON/ }).click();
  const jsonDialog = page.getByRole("dialog");
  await expect(jsonDialog.getByText(/当前 \d+ 个站点/)).toBeVisible();
  const json = await jsonDialog.getByTestId("config-json").innerText();
  expect(json).toContain(SITE_NAME);
  expect(json).toContain("hub_");
  await expect(jsonDialog.getByText("/api/config/repo.json")).toBeVisible();
});
