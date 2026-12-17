import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 外部直播源旅程：添加（自动抓取一次）→ 显式重新拉取 → 只读解析 → 勾选导入频道
test("外部直播源：抓取快照、解析预览并勾选导入频道", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  await page.getByRole("link", { name: "外部直播源" }).click();
  await page.getByRole("button", { name: "添加外部直播源" }).click();
  await page.getByLabel("名称").fill("e2e外部直播");
  await page.getByLabel("订阅地址").fill("http://localhost:3198/e2e-source.txt");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.locator("tbody tr", { hasText: "e2e外部直播" });
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "查看详情" }).click();
  await expect(page.getByText("外部直播源：e2e外部直播")).toBeVisible();

  // 首次添加已自动抓取并识别为 TXT；查看与解析只读该快照、不联网
  await expect(page.getByRole("button", { name: "解析频道" })).toBeEnabled();
  await expect(page.getByText(/分类：TXT/)).toBeVisible();
  await expect(page.locator("textarea[readonly]")).toContainText("e2e直播组");
  // 连通性检测：即时 GET 订阅地址，2xx 显示连通，不改写快照
  await page.getByRole("button", { name: "测试连通性" }).click();
  await expect(page.getByText(/连通 · \d+ms/)).toBeVisible();
  await expect(page.getByRole("button", { name: "解析频道" })).toBeEnabled();

  await page.getByRole("button", { name: "重新拉取" }).click();
  await expect(page.getByRole("button", { name: "解析频道" })).toBeEnabled();
  await expect(page.locator("textarea[readonly]")).toContainText("e2e直播组");
  await expect(page.getByText(/分类：TXT/)).toBeVisible();

  await page.getByRole("button", { name: "解析频道" }).click();
  await expect(page.getByRole("checkbox", { name: "选择频道 e2e外部频道" })).toBeVisible();
  await page.getByRole("checkbox", { name: "选择频道 e2e外部频道" }).check();
  await page.getByRole("button", { name: /导入勾选频道/ }).click();
  await expect(page.getByText(/导入完成/)).toBeVisible();

  // 回到列表：分类列展示 TXT，按分类筛选可隐藏该源
  await page.getByRole("button", { name: "返回" }).click();
  const listedRow = page.locator("tbody tr", { hasText: "e2e外部直播" });
  await expect(listedRow.getByRole("cell", { name: "TXT", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "M3U", exact: true }).click();
  await expect(listedRow).toHaveCount(0);
  await page.getByRole("button", { name: "全部", exact: true }).click();
  await expect(listedRow).toBeVisible();

  const lives = (await (await page.request.get("/api/lives")).json()) as {
    items: Array<{ name: string; channels: Array<{ name: string }> }>;
  };
  expect(lives.items.find((g) => g.name === "e2e直播组")?.channels.map((ch) => ch.name)).toEqual([
    "e2e外部频道",
  ]);
});
