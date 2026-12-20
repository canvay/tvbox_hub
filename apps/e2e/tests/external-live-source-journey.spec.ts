import { clickNavLink } from "./nav";
import { test, expect, type Page } from "@playwright/test";
import { clickRowAction } from "./row-actions";

/** 分面筛选器：打开 Popover 并选中一个选项（多选面板保持打开，结束后点触发器关闭） */
async function pickFacet(page: Page, title: string, option: string) {
  await openFacet(page, title);
  // 选项名可能带分面计数（如「可用 1」），按前缀匹配而非全等
  await page.getByRole("option", { name: new RegExp(`^${option}`) }).click();
  await closeFacet(page, title);
}

/** 分面筛选器：清除某个维度的筛选 */
async function clearFacet(page: Page, title: string) {
  await openFacet(page, title);
  await page.getByRole("option", { name: "清除筛选" }).click();
  await closeFacet(page, title);
}

async function openFacet(page: Page, title: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) !== "open") await trigger.click();
}

async function closeFacet(page: Page, title: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) === "open") await trigger.click();
}

// 外部直播源旅程：添加（自动抓取一次）→ 健康状态（检测、落库、筛选）→ 显式重新拉取 → 自动解析 → 编辑态改名 → 级联勾选导入与去重
test("外部直播源：抓取快照、解析预览并勾选导入频道", async ({ page }) => {
  await page.goto("/");

  await clickNavLink(page, "直播接口");
  await page.getByRole("button", { name: "添加" }).click();
  // 先填地址，失焦后自动取文件名作为名称；再手动改成目标名称
  await page.getByLabel("订阅地址").fill("http://localhost:3198/e2e-source.txt");
  await page.getByLabel("名称").click();
  await expect(page.getByLabel("名称")).toHaveValue("e2e-source.txt");
  await page.getByLabel("名称").fill("e2e外部直播");
  // type 固定为 0：添加表单不再出现 type 输入框
  await expect(page.getByLabel("type", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.locator("tbody tr", { hasText: "e2e外部直播" });
  await expect(row).toBeVisible();

  // 编辑表单同样不再出现 type 输入框
  await clickRowAction(page, row, "编辑");
  await expect(page.getByRole("dialog").getByLabel("type", { exact: true })).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

  const healthCell = row.locator("td").nth(4);

  // 健康列：新源默认「未测」；列表「检测」后落库为「可用」并展示最近延迟
  await expect(healthCell.getByText("未测")).toBeVisible();
  await clickRowAction(page, row, "检测");
  await expect(healthCell.getByText("可用")).toBeVisible();
  await expect(healthCell.getByText(/\d+ms/)).toBeVisible();

  await clickRowAction(page, row, "查看详情");
  await expect(page.getByText("外部直播源：e2e外部直播")).toBeVisible();

  // 首次添加已自动抓取并识别为 TXT；进入详情即自动解析该快照、不联网
  await expect(page.getByRole("button", { name: "切换频道组 e2e直播组" })).toBeVisible();
  await expect(page.getByRole("button", { name: "开始导入" })).toBeEnabled();
  await expect(page.getByText(/格式：TXT/)).toBeVisible();
  // 所有分块默认收起，展开「快照原文」查看已存内容
  await page.getByRole("button", { name: "快照原文" }).click();
  await expect(page.locator("textarea[readonly]")).toContainText("e2e直播组");
  // 连通性检测：即时 GET 订阅地址，2xx 显示连通，同时写入健康状态
  await page.getByRole("button", { name: "测试连通性" }).click();
  await expect(page.getByText(/连通 · \d+ms/)).toBeVisible();
  await expect(page.getByRole("button", { name: "切换频道组 e2e直播组" })).toBeVisible();

  await page.getByRole("button", { name: "重新拉取" }).click();
  await expect(page.getByRole("button", { name: "切换频道组 e2e直播组" })).toBeVisible();
  await page.getByRole("button", { name: "快照原文" }).click();
  await expect(page.locator("textarea[readonly]")).toContainText("e2e直播组");
  await expect(page.getByText(/格式：TXT/)).toBeVisible();

  // 分块默认收起；展开频道组后频道以表格展示
  await page.getByRole("button", { name: "切换频道组 e2e直播组" }).click();
  await expect(page.getByRole("columnheader", { name: "频道名" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "操作" })).toBeVisible();

  // 操作列检测按钮：逐条探测线路，汇总与弹窗内均显示连通结果
  const channelRow = page.locator("tbody tr", { hasText: "e2e外部频道" });
  await clickRowAction(page, channelRow, "检测线路");
  await expect(page.getByText(/1\/1 通/)).toBeVisible();
  await page.getByRole("button", { name: "查看 e2e外部频道 的线路" }).click();
  await expect(page.getByRole("dialog")).toContainText("http://localhost:3198/stream.m3u8");
  await expect(page.getByRole("dialog")).toContainText("连通");
  await page.getByRole("dialog").getByRole("button", { name: "关闭" }).click();

  // 编辑态改名，退出导入应丢弃改动、回到原始只读快照
  await page.getByRole("button", { name: "开始导入" }).click();
  await expect(page.getByRole("button", { name: "退出导入" })).toBeVisible();
  await page.getByRole("textbox", { name: "频道组名 1" }).fill("e2e改名直播组");
  await page.getByRole("textbox", { name: "频道名 1-1" }).fill("e2e改名频道");
  await expect(page.getByRole("checkbox", { name: "选择分组 e2e改名直播组 全部频道" })).toBeVisible();
  await page.getByRole("button", { name: "退出导入" }).click();
  await expect(page.getByRole("button", { name: "开始导入" })).toBeVisible();
  await expect(page.getByRole("button", { name: "切换频道组 e2e直播组" })).toBeVisible();
  await expect(page.getByRole("button", { name: "查看 e2e外部频道 的线路" })).toBeVisible();

  // 再次进入编辑态改名，用组勾选框级联全选后批量导入
  await page.getByRole("button", { name: "开始导入" }).click();
  await page.getByRole("textbox", { name: "频道组名 1" }).fill("e2e改名直播组");
  await page.getByRole("textbox", { name: "频道名 1-1" }).fill("e2e改名频道");
  await page.getByRole("checkbox", { name: "选择分组 e2e改名直播组 全部频道" }).check();
  await expect(page.getByRole("checkbox", { name: "选择频道 e2e改名频道" })).toBeChecked();
  await page.getByRole("button", { name: /导入勾选频道/ }).click();
  await expect(page.getByText("导入完成：新建 1 组、1 频道，合并 0 路")).toBeVisible();
  await expect(page.getByRole("button", { name: "开始导入" })).toBeVisible();

  // 再导入一次同名频道：线路按「地址$线路名」去重，不产生重复线路
  await page.getByRole("button", { name: "开始导入" }).click();
  await page.getByRole("button", { name: "切换频道组 e2e直播组" }).click();
  await page.getByRole("textbox", { name: "频道组名 1" }).fill("e2e改名直播组");
  await page.getByRole("textbox", { name: "频道名 1-1" }).fill("e2e改名频道");
  await page.getByRole("checkbox", { name: "选择频道 e2e改名频道" }).check();
  await page.getByRole("button", { name: /导入勾选频道/ }).click();
  await expect(page.getByText("导入完成：新建 0 组、0 频道，合并 0 路")).toBeVisible();

  // 回到列表：详情检测与列表状态同源；刷新后健康状态仍在
  await page.getByRole("button", { name: "返回" }).click();
  const listedRow = page.locator("tbody tr", { hasText: "e2e外部直播" });
  await expect(listedRow.locator("td").nth(4).getByText("可用")).toBeVisible();
  await page.reload();
  await expect(page.locator("tbody tr", { hasText: "e2e外部直播" }).locator("td").nth(4).getByText("可用")).toBeVisible();

  // 健康筛选：按状态过滤（分面多选），与格式筛选叠加
  await pickFacet(page, "状态", "失效");
  await expect(page.locator("tbody tr", { hasText: "e2e外部直播" })).toHaveCount(0);
  await clearFacet(page, "状态");
  await pickFacet(page, "状态", "可用");
  await expect(page.locator("tbody tr", { hasText: "e2e外部直播" })).toBeVisible();
  await clearFacet(page, "状态");

  // 失败路径：订阅地址返回 503，检测后显示「失效」且悬浮提示带失败原因
  await page.getByRole("button", { name: "添加" }).click();
  await page.getByLabel("名称").fill("e2e失效源");
  await page.getByLabel("订阅地址").fill("http://localhost:3198/fail.txt");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const failRow = page.locator("tbody tr", { hasText: "e2e失效源" });
  await expect(failRow).toBeVisible();
  const failHealthCell = failRow.locator("td").nth(4);
  await expect(failHealthCell.getByText("未测")).toBeVisible();
  await clickRowAction(page, failRow, "检测");
  await expect(failHealthCell.getByText("失效")).toBeVisible();
  await expect(failHealthCell.locator("div[title]")).toHaveAttribute("title", /HTTP 503/);
  await pickFacet(page, "状态", "失效");
  await expect(failRow).toBeVisible();
  await expect(page.locator("tbody tr", { hasText: "e2e外部直播" })).toHaveCount(0);
  await clearFacet(page, "状态");

  // 回到列表：格式列展示 TXT，按格式筛选可隐藏该源
  await expect(listedRow.getByRole("cell", { name: "TXT", exact: true })).toBeVisible();
  await pickFacet(page, "格式", "M3U");
  await expect(listedRow).toHaveCount(0);
  await clearFacet(page, "格式");
  await expect(listedRow).toBeVisible();

  // 顶部筛选栏：名称搜索与格式/健康筛选叠加
  const search = page.getByPlaceholder("按名称搜索");
  await search.fill("e2e失效源");
  await expect(listedRow).toHaveCount(0);
  await expect(failRow).toBeVisible();
  await search.fill("");

  // 勾选框常驻：按状态筛选后表头「全选本页」只作用于当前筛选结果
  await pickFacet(page, "状态", "失效");
  await page.getByRole("checkbox", { name: "全选本页" }).click();
  await expect(page.locator('[role="toolbar"]')).toBeVisible();

  // 批量检测：只作用于勾选结果，成功后清空勾选
  await page.locator('[role="toolbar"]').getByRole("button", { name: "批量检测" }).click();
  await expect(page.getByText(/已检测 1 个，其中 1 个不通/)).toBeVisible();
  await expect(failRow.locator("td").nth(4).getByText("失效")).toBeVisible();
  await expect(listedRow).toHaveCount(0);
  await expect(page.locator('[role="toolbar"]')).toHaveCount(0);

  // 批量删除：确认弹窗显示勾选数量，未勾选的源不受影响
  await page.getByRole("checkbox", { name: "全选本页" }).click();
  await page.locator('[role="toolbar"]').getByRole("button", { name: "批量删除" }).click();
  await expect(page.getByText(/将删除已勾选的 1 个外部直播源/)).toBeVisible();
  await page.getByRole("button", { name: "确定删除" }).click();
  await expect(failRow).toHaveCount(0);
  await clearFacet(page, "状态");
  await expect(listedRow).toBeVisible();

  // 空筛选结果：气泡隐藏（无批量按钮）
  await search.fill("不存在的名字");
  await expect(page.locator('[role="toolbar"]')).toHaveCount(0);
  await search.fill("");
  await expect(listedRow).toBeVisible();

  const lives = (await (await page.request.get("/api/lives")).json()) as {
    items: Array<{
      name: string;
      channels: Array<{ name: string; urls: Array<{ url: string; name?: string }> }>;
    }>;
  };
  const importedGroup = lives.items.find((g) => g.name === "e2e改名直播组");
  expect(importedGroup?.channels.map((ch) => ch.name)).toEqual(["e2e改名频道"]);
  // 两次导入同名频道只保留一条线路，未被重复合并
  expect(importedGroup?.channels[0].urls).toEqual([
    { url: "http://localhost:3198/stream.m3u8", name: "高清" },
  ]);
});
