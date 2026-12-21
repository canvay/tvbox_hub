import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";
import { test, expect } from "@playwright/test";

/**
 * Java 接口绑定旅程：外部数据源详情解析标记无效接口且不可勾选；
 * 自带 jar 与顶层全局 jar 两条有效接口显示绑定来源并可导入落库。
 */
test("Java 接口绑定：无效接口不可勾选，有效接口显示来源并导入落库", async ({ page }) => {
  await page.goto("/");

  // 预置两个外部数据源（列表不再提供「从地址解析」入口）
  for (const [name, url] of [
    ["e2e-java-invalid", "http://localhost:3198/java-invalid.json"],
    ["e2e-java-config", "http://localhost:3198/java-config.json"],
  ] as const) {
    const res = await page.request.post("/api/external-configs", {
      data: { name, url },
    });
    expect(res.status()).toBe(201);
  }

  await clickNavLink(page, "配置源");

  // 无效 Java 接口：无自带 jar 且配置无顶层 spider
  const invalidSourceRow = page.getByRole("row", { name: /e2e-java-invalid/ });
  await clickRowAction(page, invalidSourceRow, "查看详情");
  const detail = page.locator("main");
  await detail.getByRole("button", { name: "切换站点" }).click();
  const invalidRow = detail.getByRole("row", { name: /e2e无效Java接口/ });
  await expect(invalidRow).toBeVisible();
  await expect(invalidRow.getByText("无效：缺少爬虫包")).toBeVisible();
  await expect(invalidRow.getByText("爬虫包: 未绑定（无效接口）")).toBeVisible();
  await expect(detail.getByRole("checkbox", { name: /选择 e2e无效Java接口/ })).toBeDisabled();
  await detail.getByRole("button", { name: "返回" }).click();
  await expect(page).toHaveURL(/\/#\/external$/);

  // 有效接口：自带 jar 优先、顶层全局 jar 回退
  const validSourceRow = page.getByRole("row", { name: /e2e-java-config/ });
  await clickRowAction(page, validSourceRow, "查看详情");
  const validDetail = page.locator("main");
  await validDetail.getByRole("button", { name: "切换站点" }).click();
  const ownRow = validDetail.getByRole("row", { name: /e2e自带jar接口/ });
  const globalRow = validDetail.getByRole("row", { name: /e2e顶层jar接口/ });
  // JAR 只展示文件名，完整地址在 title 里
  await expect(ownRow.getByText(/爬虫包: own\.jar/)).toBeVisible();
  await expect(globalRow.getByText(/爬虫包: global\.jar/)).toBeVisible();
  const ownCheck = validDetail.getByRole("checkbox", { name: "选择 e2e自带jar接口" });
  const globalCheck = validDetail.getByRole("checkbox", { name: "选择 e2e顶层jar接口" });
  await expect(ownCheck).toBeEnabled();
  await expect(globalCheck).toBeEnabled();

  await ownCheck.check();
  await globalCheck.check();
  // 爬虫包区块默认收起，展开后断言勾选 Java 接口连带勾上其绑定的 Jar 包
  await validDetail.getByRole("button", { name: "切换爬虫包" }).click();
  await expect(validDetail.getByRole("checkbox", { name: "选择爬虫包 own.jar" })).toBeChecked();
  await expect(validDetail.getByRole("checkbox", { name: "选择爬虫包 global.jar" })).toBeChecked();
  await validDetail.getByRole("button", { name: "导入勾选" }).click();
  await expect(page).toHaveURL(/\/#\/external\/\d+/);

  // 两条接口落库，且分别绑定到一个 Jar 包（接口数量各为 1）
  const sites = (await (await page.request.get("/api/sites")).json()) as {
    items: Array<{ name: string }>;
  };
  expect(sites.items.some((s) => s.name === "e2e自带jar接口")).toBe(true);
  expect(sites.items.some((s) => s.name === "e2e顶层jar接口")).toBe(true);
  const pools = (await (await page.request.get("/api/settings-pools")).json()) as {
    spiderJars: Array<{ url: string; interfaceCount: number }>;
  };
  expect(
    pools.spiderJars.find((j) => j.url === "http://localhost:3198/jars/own.jar")!.interfaceCount,
  ).toBe(1);
  expect(
    pools.spiderJars.find((j) => j.url === "http://localhost:3198/jars/global.jar")!.interfaceCount,
  ).toBe(1);
});
