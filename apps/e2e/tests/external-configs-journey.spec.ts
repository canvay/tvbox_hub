import { clickNavLink } from "./nav";
import { test, expect, type Page } from "@playwright/test";
import { clickRowAction, rowActionButton } from "./row-actions";

/** 分面筛选器：打开、选/取消一个选项、关闭 */
async function openFacet(page: Page, title: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) !== "open") await trigger.click();
}
async function closeFacet(page: Page, title: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}` });
  if ((await trigger.getAttribute("data-state")) === "open") await trigger.click();
}

/**
 * 配置管理旅程（票 20）：
 * 接口页无导入入口 → 建站点接口并写备注 → 外部数据源新增/检测 → 解析导入
 * （含地址一致跳过、批量检测）→ 断言跳过不改备注 → 从地址解析 + 保存外部数据源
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

  /* 侧栏「配置管理 → 外部配置源」二级菜单直达外部数据源页 */
  await clickNavLink(page, "配置接口");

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
  await sourceRow.getByRole("button", { name: /检测/ }).click();
  await expect(sourceRow.getByRole("cell", { name: "2", exact: true })).toBeVisible();
  await expect(sourceRow.getByText(/可达/)).toBeVisible();
  await expect(sourceRow.getByText(/\d+ms/)).toBeVisible();

  // 查看详情：整页详情页，URL 带 hash；JSON 默认折叠、展开限高
  await clickRowAction(page, sourceRow, "查看详情");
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
  for (const name of [/切换站点/, /切换直播/, /切换内置直播分组/, /切换解析器/, /切换Spider jar/]) {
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

  // 详情页顶部「重新拉取」：确认后刷新 JSON 与解析块
  await detail.getByRole("button", { name: "重新拉取" }).click();
  const confirmDialog = page.getByRole("alertdialog");
  await expect(confirmDialog.getByText(/重新拉取配置原文/)).toBeVisible();
  await confirmDialog.getByRole("button", { name: "确认拉取" }).click();
  await expect(page.getByTestId("detail-config-json")).toBeVisible();
  await expect(detail.getByText("e2e导入站甲").first()).toBeVisible();
  await detail.getByRole("button", { name: "返回" }).click();
  await expect(page).toHaveURL(/\/#\/external$/);

  // 从地址解析（用完即走）：列表不再有「解析」按钮
  await expect(sourceRow.getByRole("button", { name: "解析", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /从地址解析/ }).click();
  await expect(page.getByText("从配置导入")).toBeVisible();
  await page.getByPlaceholder(/粘贴 TVBox 配置地址/).fill("http://localhost:3198/config.json");
  await page.getByRole("button", { name: /解\s*析/ }).click();

  // 解析结果页的配置原文区块：默认折叠，展开后可看 JSON
  const configSectionToggle = page.getByRole("button", { name: /配置原文/ });
  await expect(configSectionToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("parse-config-json")).toHaveCount(0);
  await configSectionToggle.click();
  await expect(page.getByTestId("parse-config-json")).toBeVisible();
  await expect(page.getByText("e2e导入站甲").first()).toBeVisible();
  await configSectionToggle.click();
  await expect(page.getByTestId("parse-config-json")).toHaveCount(0);

  // 折叠组默认收起：先展开各区块再断言内容
  for (const name of [/站点（/, /直播（/, /内置直播分组（/, /解析器（/, /Spider jar（/]) {
    const toggle = page.getByRole("button", { name });
    if (await toggle.count()) await toggle.click();
  }

  // 预览两条合法条目（票 23：只读展示）；甲与库内重复（已存在徽章）
  await expect(page.getByText("e2e导入站甲")).toBeVisible();
  await expect(page.getByText("e2e导入站乙")).toBeVisible();
  await expect(page.getByText(/已存在/)).toBeVisible();
  // 默认只读：无勾选框、无导入按钮；点「批量导入」后才出现勾选状态
  await expect(page.getByRole("checkbox", { name: "选择 e2e导入站甲" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /导入所选/ })).toHaveCount(0);
  await page.getByRole("button", { name: "批量导入" }).click();
  const checkA = page.getByRole("checkbox", { name: "选择 e2e导入站甲" });
  await expect(checkA).not.toBeChecked();
  const checkB = page.getByRole("checkbox", { name: "选择 e2e导入站乙" });
  await expect(checkB).not.toBeChecked();
  // 筛选栏在站点表格上方：站点区块表头含「全选」勾选框，区块内保留「站点检测」
  const siteSection = page
    .locator("section")
    .filter({ has: page.getByRole("button", { name: /站点（2）/ }) });
  await expect(siteSection.getByRole("checkbox", { name: "全选本页" })).toBeVisible();
  await expect(siteSection.getByRole("button", { name: "站点检测" })).toBeVisible();
  await expect(
    rowActionButton(siteSection.getByRole("row").filter({ hasText: "e2e导入站甲" })),
  ).toBeVisible();

  // 跳过条目默认折叠：只显示数量，展开后才渲染明细
  const skippedToggle = page.getByRole("button", { name: "已跳过 1 条" });
  await expect(skippedToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText(/e2e非法条目：type 必须是/)).toBeHidden();
  await skippedToggle.click();
  await expect(page.getByText(/e2e非法条目：type 必须是/)).toBeVisible();
  await skippedToggle.click();

  // 站点表格筛选栏的类型树形多选：选 4 时无匹配行，站点检测也禁用；切到 1 后恢复
  await openFacet(page, "类型");
  await page.getByRole("checkbox", { name: "全选类型：4 · JSON 扩展" }).click();
  await expect(page.getByText("e2e导入站甲")).toBeHidden();
  await expect(siteSection.getByRole("button", { name: "站点检测" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "全选类型：4 · JSON 扩展" }).click();
  await page.getByRole("checkbox", { name: "全选类型：1 · CMS JSON" }).click();
  await expect(page.getByText("e2e导入站甲")).toBeVisible();
  await expect(siteSection.getByRole("button", { name: "站点检测" })).toBeEnabled();
  await page.getByRole("button", { name: "清除筛选" }).click();
  await closeFacet(page, "类型");

  // 票 23：区块可折叠——折叠站点后条目隐藏，再展开恢复
  await page.getByRole("button", { name: /站点（2）/ }).click();
  await expect(page.getByText("e2e导入站甲")).toBeHidden();
  await page.getByRole("button", { name: /站点（2）/ }).click();
  await expect(page.getByText("e2e导入站甲")).toBeVisible();

  // 票 21/25：直播、解析器与 spider jar 区块可见，默认均不勾选
  await expect(page.getByText(/直播（1）/)).toBeVisible();
  await expect(page.getByText(/解析器（1）/)).toBeVisible();
  await expect(page.getByText(/Spider jar（1）/)).toBeVisible();
  // 原始配置入口在解析页同样可用（共用组件，rawText 来自本次解析）
  await expect(
    rowActionButton(page.getByRole("row").filter({ hasText: "e2e配置直播组" })),
  ).toBeVisible();
  await expect(
    rowActionButton(page.getByRole("row").filter({ hasText: "e2e内置直播组" })),
  ).toBeVisible();
  const checkLive = page.getByRole("checkbox", { name: "选择直播 e2e配置直播组" });
  await expect(checkLive).not.toBeChecked();
  const checkParse = page.getByRole("checkbox", { name: "选择解析器 e2e导入解析器" });
  await expect(checkParse).not.toBeChecked();
  const checkSpider = page.getByRole("checkbox", { name: /选择 spider e2e导入爬虫\.jar/ });
  await expect(checkSpider).not.toBeChecked();

  // 各区块表头全选勾选框跟着模块走：用各自区块的表头全选
  await siteSection.getByRole("checkbox", { name: "全选本页" }).click();
  await expect(checkA).toBeChecked();
  await expect(checkB).toBeChecked();
  for (const name of [/直播（1）/, /解析器（1）/, /Spider jar（1）/]) {
    await page
      .locator("section")
      .filter({ has: page.getByRole("button", { name }) })
      .getByRole("checkbox", { name: "全选本页" })
      .click();
  }
  await expect(checkLive).toBeChecked();
  await expect(checkParse).toBeChecked();
  await expect(checkSpider).toBeChecked();

  // 站点级批量检测：两条都是 stub maccms 上游 → 可用
  await siteSection.getByRole("button", { name: "站点检测" }).click();
  await expect(page.getByText(/可用 \d+ms/).first()).toBeVisible();

  // 甲（地址已存在）= 跳过，连同乙 + 直播 + 解析器 + spider 一起导入；成功后留在解析页并刷新结果
  await page.getByRole("button", { name: /导入所选/ }).click();
  await expect(page.getByText("从配置导入")).toBeVisible();
  await expect(page.getByRole("button", { name: "批量导入" })).toBeVisible();
  await expect(page.getByText(/已存在/).first()).toBeVisible();

  /* 断言外部订阅落成外部直播源，解析器与 spider jar 已落库 */
  await clickNavLink(page, "直播接口");
  await expect(page.getByRole("row", { name: /e2e配置直播组/ })).toBeVisible();
  await page.getByRole("link", { name: "解析" }).click();
  await expect(page.getByText("e2e导入解析器").first()).toBeVisible();
  await clickNavLink(page, "爬虫包");
  await expect(page.getByText("e2e导入爬虫.jar").first()).toBeVisible();

  /* 断言地址一致跳过：甲保持旧名与备注；乙是新导入 */
  await clickNavLink(page, "影视接口");
  const rowOldA = page.getByRole("row", { name: /旧名甲/ });
  await expect(rowOldA).toBeVisible();
  await expect(rowOldA.getByText("手动备注")).toBeVisible();
  await expect(page.getByRole("row", { name: /e2e导入站甲/ })).toHaveCount(0);
  const rowB = page.getByRole("row", { name: /e2e导入站乙/ });
  await expect(rowB).toBeVisible();

  /* 从地址解析（不保存直接用）+ 顺手保存为外部数据源，返回列表断言落库 */
  await clickNavLink(page, "配置接口");
  await page.getByRole("button", { name: /从地址解析/ }).click();
  await expect(page.getByPlaceholder(/粘贴 TVBox 配置地址/)).toHaveValue("");
  await page.getByPlaceholder(/粘贴 TVBox 配置地址/).fill("http://localhost:3198/config.json");
  // 地址行「保存」按钮打开弹窗，填写名称后保存
  await page.getByRole("button", { name: "保存", exact: true }).click();
  const saveDialog = page.getByRole("dialog");
  await expect(saveDialog.getByLabel("配置地址")).toHaveValue("http://localhost:3198/config.json");
  await saveDialog.getByPlaceholder("如：儿童模式源").fill("e2e临时收藏");
  await saveDialog.getByRole("button", { name: "保存", exact: true }).click();
  await page
    .getByRole("button", { name: /返回列表/ })
    .last()
    .click();
  await expect(page.getByRole("row", { name: /e2e临时收藏/ })).toBeVisible();
});
