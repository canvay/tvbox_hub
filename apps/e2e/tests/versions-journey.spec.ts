import { test, expect } from "@playwright/test";
import { clickRowAction } from "./row-actions";

const SITE_NAME = "e2e版本站";

async function openApp(page: import("@playwright/test").Page) {
  await page.goto("/");
}

// 端点鉴权用例必须以未登录状态发出请求，覆盖全局预登录会话。
test.describe("未登录", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("版本管理端点受登录保护", async ({ request }) => {
    const res = await request.get("/api/config-versions");
    expect(res.status()).toBe(401);
    // repo.json 仍公开
    expect((await request.get("/api/config/repo.json")).status()).toBe(200);
  });
});

test("版本旅程：入方案成员→生成版本→移出成员→回滚→成员恢复", async ({ page }) => {
  await openApp(page);

  // 添加站点并加入默认方案
  await page.getByRole("link", { name: "影视接口", exact: true }).click();
  await page.getByRole("button", { name: "添加接口" }).click();
  await page.getByLabel("名称").fill(SITE_NAME);
  await page
    .getByLabel("接口地址")
    .fill("https://ver.example.com/api.php/provide/vod");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.getByRole("row", { name: new RegExp(SITE_NAME) });
  await expect(row).toBeVisible();

  const siteId = await page.evaluate(async () => {
    const res = await fetch("/api/sites");
    const body = (await res.json()) as { items: Array<{ id: number; name: string }> };
    // 注意：evaluate 在浏览器执行，闭包变量不可用，站名需内联
    return body.items.find((s) => s.name === "e2e版本站")!.id;
  });
  const members1 = (await (
    await page.request.get("/api/profiles/default/members")
  ).json()) as { siteIds: number[] };
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [...members1.siteIds, siteId], channelIds: [], parseIds: [] },
  });

  // 生成版本
  await page.getByRole("link", { name: "接口版本", exact: true }).click();
  await page.getByRole("button", { name: "生成版本" }).click();
  await expect(
    page.getByRole("row", { name: /#\d+/ }).first(),
  ).toBeVisible();

  // 移出成员（制造与快照的差异）
  await page.request.put("/api/profiles/default/members", {
    data: {
      siteIds: members1.siteIds.filter((id) => id !== siteId),
      channelIds: [],
      parseIds: [],
    },
  });

  // 回滚到最新快照（数据行第一行；表头行也是 role=row，需排除）
  await page.getByRole("link", { name: "接口版本", exact: true }).click();
  await page.getByRole("row", { name: /#\d+/ }).first().getByRole("button", { name: "回滚" }).click();
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByText(/已回滚/)).toBeVisible();

  // 成员恢复：repo.json 重新包含该站点
  const cfg = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as { sites: Array<{ name: string }> };
  expect(cfg.sites.some((s) => s.name === SITE_NAME)).toBe(true);

  // 查看手动快照（列表倒序：第一行是回滚自动快照；第二行才是）内容包含站点名
  await page.getByRole("link", { name: "接口版本", exact: true }).click();
  const versionRow = page.getByRole("row", { name: /#\d+/ }).nth(1);
  await clickRowAction(page, versionRow, "查看");
  const json = await page.getByTestId("version-json").innerText();
  expect(json).toContain(SITE_NAME);
});
