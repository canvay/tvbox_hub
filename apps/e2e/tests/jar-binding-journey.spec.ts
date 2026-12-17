import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

/**
 * Java 接口绑定旅程：外部数据源解析预览标记无效接口且不可勾选；
 * 自带 jar 与顶层全局 jar 两条有效接口显示绑定来源并可导入落库。
 */
test("Java 接口绑定：无效接口不可勾选，有效接口显示来源并导入落库", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  // 无效 Java 接口：无自带 jar 且配置无顶层 spider
  await page.getByRole("link", { name: "外部数据源" }).click();
  await page.getByRole("button", { name: /从地址解析/ }).click();
  await page
    .getByPlaceholder(/粘贴 TVBox 配置地址/)
    .fill("http://localhost:3198/java-invalid.json");
  await page.getByRole("button", { name: "解析", exact: true }).click();
  await page.getByRole("button", { name: "批量导入" }).click();
  const invalidRow = page.getByRole("row", { name: /e2e无效Java接口/ });
  await expect(invalidRow).toBeVisible();
  await expect(invalidRow.getByText("无效：缺少 Jar 包")).toBeVisible();
  await expect(invalidRow.getByText("JAR: 未绑定（无效接口）")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /选择 e2e无效Java接口/ })).toBeDisabled();

  // 有效接口：自带 jar 优先、顶层全局 jar 回退
  await page
    .getByPlaceholder(/粘贴 TVBox 配置地址/)
    .fill("http://localhost:3198/java-config.json");
  await page.getByRole("button", { name: "解析", exact: true }).click();
  await page.getByRole("button", { name: "批量导入" }).click();
  const ownRow = page.getByRole("row", { name: /e2e自带jar接口/ });
  const globalRow = page.getByRole("row", { name: /e2e顶层jar接口/ });
  // JAR 只展示文件名，完整地址在 title 里
  await expect(ownRow.getByText(/JAR: own\.jar/)).toBeVisible();
  await expect(globalRow.getByText(/JAR: global\.jar/)).toBeVisible();
  const ownCheck = page.getByRole("checkbox", { name: "选择 e2e自带jar接口" });
  const globalCheck = page.getByRole("checkbox", { name: "选择 e2e顶层jar接口" });
  await expect(ownCheck).toBeEnabled();
  await expect(globalCheck).toBeEnabled();

  await ownCheck.check();
  await globalCheck.check();
  // 勾选 Java 接口连带勾上其绑定的 Jar 包（自带 jar → own.jar，顶层全局 → global.jar）
  await expect(page.getByRole("checkbox", { name: "选择 spider own.jar" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "选择 spider global.jar" })).toBeChecked();
  await page.getByRole("button", { name: /导入所选/ }).click();
  await expect(page.getByText("从配置导入")).toBeVisible();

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
