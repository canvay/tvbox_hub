import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

async function login(page: import("@playwright/test").Page) {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();
}

const SITE_HOST = "e2e-resource.example.com";
const SITE_NAME = "e2e资源站";

test("站点旅程：新建站点→接口按 host 自动关联→删除站点只解绑接口", async ({ page }) => {
  await login(page);

  // 新建真实站点
  await page.getByRole("link", { name: "站点", exact: true }).click();
  await page.getByRole("button", { name: "新建站点" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Host").fill(SITE_HOST);
  await dialog.getByLabel("站点名称").fill(SITE_NAME);
  await dialog.getByRole("button", { name: /确\s*定/ }).click();
  const siteRow = page.getByRole("row", { name: new RegExp(SITE_NAME) });
  await expect(siteRow).toBeVisible();
  await expect(siteRow.getByText(SITE_HOST)).toBeVisible();

  // 同名/同 host 重复被拒
  await page.getByRole("button", { name: "新建站点" }).click();
  const dupDialog = page.getByRole("dialog");
  await dupDialog.getByLabel("Host").fill("other.example.com");
  await dupDialog.getByLabel("站点名称").fill(SITE_NAME);
  await dupDialog.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByText("host 或站点名称已存在")).toBeVisible();
  await dupDialog.getByRole("button", { name: "取消" }).click();

  // 新增接口：接口 url 的 host 与站点一致 → 自动关联
  await page.getByRole("link", { name: "站点接口", exact: true }).click();
  await page.getByRole("button", { name: "添加接口" }).click();
  const apiDialog = page.getByRole("dialog");
  await apiDialog.getByLabel("名称").fill("e2e归组接口");
  await apiDialog.getByLabel("接口地址").fill(`https://${SITE_HOST}/api.php/provide/vod`);
  await apiDialog.getByRole("button", { name: /确\s*定/ }).click();
  const apiRow = page.getByRole("row", { name: /e2e归组接口/ });
  await expect(apiRow).toBeVisible();
  await expect(apiRow.getByText(SITE_NAME)).toBeVisible();

  // 站点页接口数变为 1
  await page.getByRole("link", { name: "站点", exact: true }).click();
  await expect(siteRow.getByText("1")).toBeVisible();

  // 删除站点：接口保留但解除关联
  await siteRow.getByRole("button", { name: "删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "确定" }).click();
  await expect(siteRow).toHaveCount(0);

  await page.getByRole("link", { name: "站点接口", exact: true }).click();
  await expect(apiRow.getByText("未关联")).toBeVisible();
});

test("配置输出旅程：关联站点的接口以站点名进入方案", async ({ page }) => {
  await login(page);

  await page.getByRole("link", { name: "站点", exact: true }).click();
  await page.getByRole("button", { name: "新建站点" }).click();
  const siteDialog = page.getByRole("dialog");
  await siteDialog.getByLabel("Host").fill("display.example.com");
  await siteDialog.getByLabel("站点名称").fill("e2e展示站");
  await siteDialog.getByRole("button", { name: /确\s*定/ }).click();

  await page.getByRole("link", { name: "站点接口", exact: true }).click();
  await page.getByRole("button", { name: "添加接口" }).click();
  const apiDialog = page.getByRole("dialog");
  await apiDialog.getByLabel("名称").fill("e2e展示接口");
  await apiDialog.getByLabel("接口地址").fill("https://display.example.com/api.php/provide/vod");
  await apiDialog.getByRole("button", { name: /确\s*定/ }).click();

  const apiId = await page.evaluate(async () => {
    const res = await fetch("/api/sites");
    const body = (await res.json()) as { items: Array<{ id: number; name: string }> };
    return body.items.find((s) => s.name === "e2e展示接口")!.id;
  });
  const members = (await (
    await page.request.get("/api/profiles/default/members")
  ).json()) as { siteIds: number[] };
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [...members.siteIds, apiId], channelIds: [], parseIds: [] },
  });
  const cfg = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as { sites: Array<{ name: string }> };
  expect(cfg.sites.some((s) => s.name === "e2e展示站")).toBe(true);
});

test("站点接口旅程：手动选择所属站点", async ({ page }) => {
  await login(page);

  await page.getByRole("link", { name: "站点", exact: true }).click();
  await page.getByRole("button", { name: "新建站点" }).click();
  const siteDialog = page.getByRole("dialog");
  await siteDialog.getByLabel("Host").fill("manual.example.com");
  await siteDialog.getByLabel("站点名称").fill("e2e手动站点");
  await siteDialog.getByRole("button", { name: /确\s*定/ }).click();

  await page.getByRole("link", { name: "站点接口", exact: true }).click();
  await page.getByRole("button", { name: "添加接口" }).click();
  const apiDialog = page.getByRole("dialog");
  await apiDialog.getByLabel("名称").fill("e2e手动关联接口");
  await apiDialog.getByLabel("接口地址").fill("https://unrelated.example.com/api.php/provide/vod");
  await apiDialog.locator("#site-owner").click();
  await page.getByRole("option", { name: /e2e手动站点/ }).click();
  await apiDialog.getByRole("button", { name: /确\s*定/ }).click();

  const apiRow = page.getByRole("row", { name: /e2e手动关联接口/ });
  await expect(apiRow).toBeVisible();
  await expect(apiRow.getByText("e2e手动站点")).toBeVisible();
});
