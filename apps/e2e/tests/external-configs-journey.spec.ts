import { clickNavLink } from "./nav";
import { test, expect, type Page } from "@playwright/test";
import { clickRowAction } from "./row-actions";

// 解析导入长旅程在分片并行时步骤较多，放宽默认 30s 超时
test.setTimeout(60_000);

/** 分面筛选器：打开、选/取消一个选项、关闭 */
async function openFacet(page: Page, title: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) !== "open") await trigger.click();
}
async function closeFacet(page: Page, title: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) === "open") await trigger.click();
}

test("外部数据源弹窗空提交：字段内联错误并关联无障碍属性", async ({ page }) => {
  await page.goto("/");
  await clickNavLink(page, "外部配置源");
  await page.getByRole("button", { name: "添加" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "确定" }).click();

  for (const [label, message] of [
    ["名称", "名称不能为空"],
    ["配置地址", "地址必须是 http(s):// 开头的 URL"],
  ] as const) {
    const input = dialog.getByLabel(label, { exact: true });
    await expect(input).toHaveAttribute("aria-invalid", "true");
    const describedBy = await input.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const error = dialog.locator(`#${describedBy}`);
    await expect(error).toHaveAttribute("role", "alert");
    await expect(error).toHaveText(message);
  }
});

/**
 * 配置管理旅程（票 20）：
 * 接口页无导入入口 → 建站点接口并写备注 → 外部数据源新增/检测 → 详情页解析导入
 * （含地址一致跳过、批量检测）→ 断言跳过不改备注
 */
test("配置管理旅程：外部数据源检测、解析导入、地址重复跳过", async ({ page }) => {
  await page.goto("/");

  /* 站点管理：导入入口已移除 */
  await clickNavLink(page, "影视接口");
  await expect(page.getByRole("button", { name: /导\s*入/ })).toHaveCount(0);

  // 建接口「旧名甲」：与 stub 配置第一条同 api（预置为"已存在"），带手动备注
  await page.getByRole("button", { name: "添加" }).click();
  const siteModal = page.getByRole("dialog");
  await siteModal.getByPlaceholder("如：示例采集站").fill("旧名甲");
  await siteModal
    .getByPlaceholder("https://example.com/api.php/provide/vod")
    .fill("http://localhost:3198/import-a.php/provide/vod");
  await siteModal.getByRole("textbox", { name: "备注" }).fill("手动备注");
  await siteModal.getByRole("button", { name: "确定" }).click();
  await expect(page.getByRole("row", { name: /旧名甲/ })).toBeVisible();

  /* 侧栏「资源池 → 外部源 → 外部配置源」直达外部配置源页 */
  await clickNavLink(page, "外部配置源");

  // 新增外部数据源
  await page.getByRole("button", { name: "添加" }).click();
  const srcModal = page.getByRole("dialog");
  await srcModal.getByPlaceholder("如：儿童模式源").fill("e2e外部数据源");
  await srcModal
    .getByPlaceholder("https://example.com/config.json")
    .fill("http://localhost:3198/config.json");
  await srcModal.getByRole("button", { name: "确定" }).click();
  const sourceRow = page.getByRole("row", { name: /e2e外部数据源/ });
  await expect(sourceRow).toBeVisible();

  // 地址级检测：成功写回站点数与响应耗时（站点数独立成列）
  await clickRowAction(page, sourceRow, "检测");
  await expect(sourceRow.getByRole("cell", { name: "2", exact: true })).toBeVisible();
  await expect(sourceRow.getByText(/可达/)).toBeVisible();
  // 延迟独立成列、默认隐藏，视图菜单开启后展示
  await page.getByRole("button", { name: "视图" }).click();
  await page.getByRole("menuitemcheckbox", { name: "延迟" }).click();
  await page.keyboard.press("Escape");
  await expect(sourceRow.getByText(/\d+ms/)).toBeVisible();

  // 查看详情：整页详情页，URL 带 hash；JSON 默认折叠、展开限高
  await clickRowAction(page, sourceRow, "查看");
  await expect(page).toHaveURL(/\/#\/external\/\d+/);
  const detail = page.locator("main");
  const jsonToggle = detail.getByRole("button", { name: /配置原文/ });
  await expect(jsonToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("detail-config-json")).toHaveCount(0);
  await jsonToggle.click();
  await expect(page.getByTestId("detail-config-json")).toBeVisible();
  await expect(detail.getByText("e2e导入站甲").first()).toBeVisible();
  await expect(detail.getByText(/来源：/)).toBeVisible();
  await expect(detail.getByText(/最近拉取：/)).toBeVisible();

  // 折叠组默认收起：先展开各区块再断言内容
  for (const name of [/切换站点/, /切换直播/, /切换内置直播分组/, /切换解析器/, /切换爬虫包/]) {
    const toggle = detail.getByRole("button", { name });
    if (await toggle.count()) await toggle.click();
  }

  // 站点表格：原始 JSON 按名称查回原文条目
  const detailRowA = detail.getByRole("row").filter({ hasText: "e2e导入站甲" });
  await clickRowAction(page, detailRowA, "原始 JSON");
  await expect(page.getByRole("dialog")).toContainText("e2e-ext-value");
  await page.keyboard.press("Escape");

  // 直播与内置分组：按名称查回原文 lives[] 条目查看原始配置
  const liveRow = detail.getByRole("row").filter({ hasText: "e2e配置直播组" });
  await clickRowAction(page, liveRow, "原始配置");
  await expect(page.getByRole("dialog")).toContainText("live.txt");
  await page.keyboard.press("Escape");
  const builtinRow = detail.getByRole("row").filter({ hasText: "e2e内置直播组" });
  await clickRowAction(page, builtinRow, "原始配置");
  await expect(page.getByRole("dialog")).toContainText("e2e内置频道");
  await page.keyboard.press("Escape");

  // 解析块分块展示；勾选框常驻，批量操作走悬浮条（与「外部直播源」详情一致）
  await expect(detail.getByRole("button", { name: /切换站点/ })).toBeVisible();
  await expect(detail.getByText("e2e导入站乙").first()).toBeVisible();
  const detailCheckA = detail.getByRole("checkbox", { name: "选择 e2e导入站甲" });
  await expect(detailCheckA).not.toBeChecked();
  await detailCheckA.click();
  await expect(detailCheckA).toBeChecked();
  await expect(detail.getByRole("button", { name: "导入勾选" })).toBeVisible();
  await detail.getByRole("button", { name: "清空" }).click();
  await expect(detailCheckA).not.toBeChecked();

  // 详情页顶部「更新」：确认后刷新 JSON 与解析块
  await detail.getByRole("button", { name: "更新" }).click();
  const confirmDialog = page.getByRole("alertdialog");
  await expect(confirmDialog.getByText(/重新拉取配置原文/)).toBeVisible();
  await confirmDialog.getByRole("button", { name: "确认拉取" }).click();
  await expect(page.getByTestId("detail-config-json")).toBeVisible();
  await expect(detail.getByText("e2e导入站甲").first()).toBeVisible();
  await detail.getByRole("button", { name: "返回" }).click();
  await expect(page).toHaveURL(/\/#\/external$/);

  // 列表不再有「解析」按钮与「从地址解析」入口
  await expect(sourceRow.getByRole("button", { name: "解析", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /从地址解析/ })).toHaveCount(0);

  // 再次进入详情页：展开各区块并完成整批解析导入
  await clickRowAction(page, sourceRow, "查看");
  await expect(page).toHaveURL(/\/#\/external\/\d+/);
  const importDetail = page.locator("main");
  await expect(importDetail.getByRole("button", { name: "切换站点" })).toBeVisible();
  for (const name of [/切换站点/, /切换直播/, /切换内置直播分组/, /切换解析器/, /切换爬虫包/]) {
    const toggle = importDetail.getByRole("button", { name });
    if (await toggle.count()) await toggle.click();
  }

  // 预览两条合法条目（票 23）：详情页恒为勾选态，无「批量导入」开关
  await expect(importDetail.getByText("e2e导入站甲").first()).toBeVisible();
  await expect(importDetail.getByText("e2e导入站乙").first()).toBeVisible();
  await expect(importDetail.getByRole("button", { name: "批量导入" })).toHaveCount(0);
  const checkA = importDetail.getByRole("checkbox", { name: "选择 e2e导入站甲" });
  await expect(checkA).not.toBeChecked();
  const checkB = importDetail.getByRole("checkbox", { name: "选择 e2e导入站乙" });
  await expect(checkB).not.toBeChecked();
  // 筛选栏在站点表格上方：站点区块表头含「全选」勾选框
  await expect(importDetail.getByRole("checkbox", { name: "全选本页" }).first()).toBeVisible();

  // 跳过条目默认折叠：只显示数量，展开后才渲染明细
  const skippedToggle = importDetail.getByRole("button", { name: "已跳过 1 条" });
  await expect(skippedToggle).toHaveAttribute("aria-expanded", "false");
  await expect(importDetail.getByText(/e2e非法条目：type 必须是/)).toBeHidden();
  await skippedToggle.click();
  await expect(importDetail.getByText(/e2e非法条目：type 必须是/)).toBeVisible();
  await skippedToggle.click();

  // 站点表格筛选栏的类型树形多选：选 4 时无匹配行；切到 1 后恢复
  await openFacet(page, "类型");
  await page.getByRole("checkbox", { name: "全选类型：4 · JSON 扩展" }).click();
  await expect(importDetail.getByText("e2e导入站甲").first()).toBeHidden();
  await page.getByRole("checkbox", { name: "全选类型：4 · JSON 扩展" }).click();
  await page.getByRole("checkbox", { name: "全选类型：1 · CMS JSON" }).click();
  await expect(importDetail.getByText("e2e导入站甲").first()).toBeVisible();
  await page.getByRole("button", { name: "清除筛选" }).click();
  await closeFacet(page, "类型");

  // 票 23：区块可折叠——折叠站点后条目隐藏，再展开恢复
  await importDetail.getByRole("button", { name: "切换站点" }).click();
  await expect(importDetail.getByText("e2e导入站甲").first()).toBeHidden();
  await importDetail.getByRole("button", { name: "切换站点" }).click();
  await expect(importDetail.getByText("e2e导入站甲").first()).toBeVisible();

  // 票 21/25：直播、解析器与 spider jar 区块可见，默认均不勾选
  await expect(importDetail.getByText(/直播（1）/)).toBeVisible();
  await expect(importDetail.getByText(/解析器（1）/)).toBeVisible();
  await expect(importDetail.getByText(/爬虫包（1）/)).toBeVisible();
  const checkLive = importDetail.getByRole("checkbox", { name: "选择直播 e2e配置直播组" });
  await expect(checkLive).not.toBeChecked();
  const checkParse = importDetail.getByRole("checkbox", { name: "选择解析器 e2e导入解析器" });
  await expect(checkParse).not.toBeChecked();
  const checkSpider = importDetail.getByRole("checkbox", { name: /选择爬虫包 e2e导入爬虫\.jar/ });
  await expect(checkSpider).not.toBeChecked();

  // 各区块表头全选勾选框跟着模块走：逐块全选
  const selectAllBoxes = importDetail.getByRole("checkbox", { name: "全选本页" });
  const selectAllCount = await selectAllBoxes.count();
  for (let i = 0; i < selectAllCount; i++) await selectAllBoxes.nth(i).click();
  await expect(checkA).toBeChecked();
  await expect(checkB).toBeChecked();
  await expect(checkLive).toBeChecked();
  await expect(checkParse).toBeChecked();
  await expect(checkSpider).toBeChecked();

  // 选中后悬浮条出现「站点检测」：两条都是 stub maccms 上游 → 可用
  await importDetail.getByRole("button", { name: "站点检测" }).click();
  await expect(importDetail.getByText(/可用 \d+ms/).first()).toBeVisible();

  // 甲（地址已存在）= 跳过，连同乙 + 直播 + 解析器 + spider 一起导入；成功后留在详情页并刷新结果
  await importDetail.getByRole("button", { name: "导入勾选" }).click();
  await expect(page).toHaveURL(/\/#\/external\/\d+/);

  /* 断言外部订阅落成外部直播源，解析器与 spider jar 已落库 */
  await clickNavLink(page, "直播源");
  await expect(page.getByRole("row", { name: /e2e配置直播组/ })).toBeVisible();
  // #184：全量导入落成的外部直播源，来源记为导入它的外部数据源
  await expect(
    page.getByRole("row", { name: /e2e配置直播组/ }).getByText("导入 · e2e外部数据源"),
  ).toBeVisible();
  await page.getByRole("link", { name: "解析" }).click();
  await expect(page.getByText("e2e导入解析器").first()).toBeVisible();
  await clickNavLink(page, "爬虫包");
  await expect(page.getByText("e2e导入爬虫.jar").first()).toBeVisible();

  /* 断言地址一致跳过：甲保持旧名与备注（#198 备注列彻底移除，改从 API / 编辑表单核验）；乙是新导入 */
  const sitesAfterImport = (await (await page.request.get("/api/sites")).json()) as {
    items: Array<{ name: string; remark: string | null }>;
  };
  expect(sitesAfterImport.items.find((s) => s.name === "旧名甲")?.remark).toBe("手动备注");
  await clickNavLink(page, "影视接口");
  const rowOldA = page.getByRole("row", { name: /旧名甲/ });
  await expect(rowOldA).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "备注" })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /e2e导入站甲/ })).toHaveCount(0);
  const rowB = page.getByRole("row", { name: /e2e导入站乙/ });
  await expect(rowB).toBeVisible();
  // #184：手动建的接口来源是「手动添加」，导入建的接口来源是「导入 · 外部数据源名」；
  // 地址命中被跳过的条目保持原来源
  await expect(rowOldA.getByText("手动添加", { exact: true })).toBeVisible();
  await expect(rowB.getByText("导入 · e2e外部数据源", { exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "来源" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "更新时间" })).toBeVisible();
});
