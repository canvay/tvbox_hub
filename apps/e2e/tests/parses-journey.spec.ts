import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 解析器旅程：添加 → 出现在列表且进 repo.json → 停用排除 → 删除
test("解析器旅程：添加、配置输出、停用排除、删除", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  await page.getByRole("menuitem", { name: "解析器" }).click();

  // 添加解析器（默认类型 0 · Url解析）
  await page.getByRole("button", { name: "添加解析器" }).click();
  await page.getByLabel("名称").fill("e2e解析器");
  await page.getByLabel("解析地址").fill("https://parse.example.com/jx?url=");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.getByRole("row", { name: /e2e解析器/ });
  await expect(row).toBeVisible();
  await expect(row.getByText("Url解析")).toBeVisible();

  // repo.json 的 parses 包含它
  const cfg = (await (await request.get("/api/config/repo.json")).json()) as {
    parses: Array<{ name: string }>;
  };
  expect(cfg.parses.some((p) => p.name === "e2e解析器")).toBe(true);

  // 停用 → 排除出配置
  await row.getByRole("switch").click();
  await expect(row.getByRole("switch")).not.toBeChecked();
  const cfg2 = (await (await request.get("/api/config/repo.json")).json()) as {
    parses: Array<{ name: string }>;
  };
  expect(cfg2.parses.some((p) => p.name === "e2e解析器")).toBe(false);

  // 删除
  await row.getByRole("button", { name: "删除" }).click();
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: /e2e解析器/ })).toHaveCount(0);
});
