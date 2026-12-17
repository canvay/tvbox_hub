import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 外部直播源旅程：添加（自动抓取一次）→ 健康状态（检测、落库、筛选）→ 显式重新拉取 → 只读解析 → 勾选导入频道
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
  // type 固定为 0：添加表单不再出现 type 输入框
  await expect(page.getByLabel("type", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.locator("tbody tr", { hasText: "e2e外部直播" });
  await expect(row).toBeVisible();

  // 编辑表单同样不再出现 type 输入框
  await row.getByRole("button", { name: "编辑 e2e外部直播" }).click();
  await expect(page.getByRole("dialog").getByLabel("type", { exact: true })).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

  const healthCell = row.locator("td").nth(3);

  // 健康列：新源默认「未测」；列表「检测」后落库为「可用」并展示最近延迟
  await expect(healthCell.getByText("未测")).toBeVisible();
  await row.getByRole("button", { name: "检测 e2e外部直播" }).click();
  await expect(healthCell.getByText("可用")).toBeVisible();
  await expect(healthCell.getByText(/\d+ms/)).toBeVisible();

  await row.getByRole("button", { name: "查看详情" }).click();
  await expect(page.getByText("外部直播源：e2e外部直播")).toBeVisible();

  // 首次添加已自动抓取并识别为 TXT；查看与解析只读该快照、不联网
  await expect(page.getByRole("button", { name: "解析频道" })).toBeEnabled();
  await expect(page.getByText(/分类：TXT/)).toBeVisible();
  await expect(page.locator("textarea[readonly]")).toContainText("e2e直播组");
  // 连通性检测：即时 GET 订阅地址，2xx 显示连通，同时写入健康状态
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

  // 回到列表：详情检测与列表状态同源；刷新后健康状态仍在
  await page.getByRole("button", { name: "返回" }).click();
  const listedRow = page.locator("tbody tr", { hasText: "e2e外部直播" });
  await expect(listedRow.locator("td").nth(3).getByText("可用")).toBeVisible();
  await page.reload();
  await expect(page.locator("tbody tr", { hasText: "e2e外部直播" }).locator("td").nth(3).getByText("可用")).toBeVisible();

  // 健康筛选：按状态过滤，与分类筛选叠加
  const healthSelect = page.getByRole("combobox", { name: "健康筛选" });
  await healthSelect.click();
  await page.getByRole("option", { name: "失效" }).click();
  await expect(page.locator("tbody tr", { hasText: "e2e外部直播" })).toHaveCount(0);
  await healthSelect.click();
  await page.getByRole("option", { name: "可用" }).click();
  await expect(page.locator("tbody tr", { hasText: "e2e外部直播" })).toBeVisible();
  await healthSelect.click();
  await page.getByRole("option", { name: "全部状态" }).click();

  // 失败路径：订阅地址返回 503，检测后显示「失效」且悬浮提示带失败原因
  await page.getByRole("button", { name: "添加外部直播源" }).click();
  await page.getByLabel("名称").fill("e2e失效源");
  await page.getByLabel("订阅地址").fill("http://localhost:3198/fail.txt");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const failRow = page.locator("tbody tr", { hasText: "e2e失效源" });
  await expect(failRow).toBeVisible();
  const failHealthCell = failRow.locator("td").nth(3);
  await expect(failHealthCell.getByText("未测")).toBeVisible();
  await failRow.getByRole("button", { name: "检测 e2e失效源" }).click();
  await expect(failHealthCell.getByText("失效")).toBeVisible();
  await expect(failHealthCell.locator("div[title]")).toHaveAttribute("title", /HTTP 503/);
  await healthSelect.click();
  await page.getByRole("option", { name: "失效" }).click();
  await expect(failRow).toBeVisible();
  await expect(page.locator("tbody tr", { hasText: "e2e外部直播" })).toHaveCount(0);
  await healthSelect.click();
  await page.getByRole("option", { name: "全部状态" }).click();

  // 回到列表：分类列展示 TXT，按分类筛选可隐藏该源
  await expect(listedRow.getByRole("cell", { name: "TXT", exact: true })).toBeVisible();
  const categorySelect = page.getByRole("combobox", { name: "类型筛选" });
  await categorySelect.click();
  await page.getByRole("option", { name: "M3U" }).click();
  await expect(listedRow).toHaveCount(0);
  await categorySelect.click();
  await page.getByRole("option", { name: "全部类型" }).click();
  await expect(listedRow).toBeVisible();

  // 顶部筛选栏：名称搜索与分类/健康筛选叠加
  const search = page.getByPlaceholder("按名称搜索");
  await search.fill("e2e失效源");
  await expect(listedRow).toHaveCount(0);
  await expect(failRow).toBeVisible();
  await search.fill("");

  // 批量模式：参考站点接口页，进入后逐行勾选（全选只作用于当前筛选结果）
  await healthSelect.click();
  await page.getByRole("option", { name: "失效" }).click();
  await page.getByRole("button", { name: "批量操作" }).click();
  await page.getByRole("button", { name: "全选" }).click();
  await expect(page.getByText(/已选 1\/1/)).toBeVisible();

  // 批量检测：只作用于勾选结果，并反馈通过/不通统计
  await page.getByRole("button", { name: "批量检测" }).click();
  await expect(page.getByText(/已检测 1 个，其中 1 个不通/)).toBeVisible();
  await expect(failRow.locator("td").nth(4).getByText("失效")).toBeVisible();
  await expect(listedRow).toHaveCount(0);

  // 批量删除：确认弹窗显示勾选数量，未勾选的源不受影响
  await page.getByRole("button", { name: "批量删除" }).click();
  await expect(page.getByText(/将删除已勾选的 1 个外部直播源/)).toBeVisible();
  await page.getByRole("button", { name: "确定删除" }).click();
  await expect(failRow).toHaveCount(0);
  await healthSelect.click();
  await page.getByRole("option", { name: "全部状态" }).click();
  await expect(listedRow).toBeVisible();

  // 空筛选结果：勾选被清空，批量按钮禁用
  await search.fill("不存在的名字");
  await expect(page.getByRole("button", { name: "批量检测" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "批量删除" })).toBeDisabled();
  await search.fill("");
  await expect(listedRow).toBeVisible();
  await page.getByRole("button", { name: "取消勾选" }).click();

  const lives = (await (await page.request.get("/api/lives")).json()) as {
    items: Array<{ name: string; channels: Array<{ name: string }> }>;
  };
  expect(lives.items.find((g) => g.name === "e2e直播组")?.channels.map((ch) => ch.name)).toEqual([
    "e2e外部频道",
  ]);
});
