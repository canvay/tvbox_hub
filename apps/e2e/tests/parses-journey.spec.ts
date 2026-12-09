import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 解析器旅程：添加 → 入默认方案成员 → 配置含 → 移出成员 → 配置排除 → 删除
test("解析器旅程：添加、成员关系、配置输出与排除、删除", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  await page.getByRole("menuitem", { name: "解析器" }).click();

  // 添加解析器（默认类型 0 · Url解析；入池不入方案）
  await page.getByRole("button", { name: "添加解析器" }).click();
  await page.getByLabel("名称").fill("e2e解析器");
  await page.getByLabel("解析地址").fill("https://parse.example.com/jx?url=");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.getByRole("row", { name: /e2e解析器/ });
  await expect(row).toBeVisible();
  await expect(row.getByText("Url解析")).toBeVisible();

  const parseId = await page.evaluate(async () => {
    const res = await fetch("/api/parses");
    const body = (await res.json()) as { items: Array<{ id: number; name: string }> };
    return body.items.find((p) => p.name === "e2e解析器")!.id;
  });

  // 入池未入方案 → repo.json 不含
  const cfg1 = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as { parses: Array<{ name: string }> };
  expect(cfg1.parses.some((p) => p.name === "e2e解析器")).toBe(false);

  // 加入默认方案成员 → repo.json 含
  const members = (await (
    await page.request.get("/api/profiles/default/members")
  ).json()) as { parseIds: number[] };
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [], channelIds: [], parseIds: [...members.parseIds, parseId] },
  });
  const cfg2 = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as { parses: Array<{ name: string }> };
  expect(cfg2.parses.some((p) => p.name === "e2e解析器")).toBe(true);

  // 移出成员 → 排除出配置
  await page.request.put("/api/profiles/default/members", {
    data: {
      siteIds: [],
      channelIds: [],
      parseIds: members.parseIds.filter((id) => id !== parseId),
    },
  });
  const cfg3 = (await (
    await page.request.get("/api/config/repo.json")
  ).json()) as { parses: Array<{ name: string }> };
  expect(cfg3.parses.some((p) => p.name === "e2e解析器")).toBe(false);

  // 删除
  await row.getByRole("button", { name: "删除" }).click();
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: /e2e解析器/ })).toHaveCount(0);
});
