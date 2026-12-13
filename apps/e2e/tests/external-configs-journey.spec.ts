import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

/**
 * 配置管理旅程（票 20）：
 * 站点页无导入入口 → 站点管理建组建站 → 外部源新增/测活 → 解析导入
 * （含重复站点覆盖更新、批量测活）→ 断言覆盖更新保分组与备注 → 从地址导入 + 保存外部源
 */
test("配置管理旅程：外部源测活、解析导入、覆盖更新保分组", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  /* 站点管理：导入入口已移除 */
  await page.getByRole("link", { name: "站点" }).click();
  await expect(page.getByRole("button", { name: /导\s*入/ })).toHaveCount(0);

  // 建分组「e2e导入分组」
  await page.getByRole("button", { name: /管理分组/ }).click();
  const groupModal = page.getByRole("dialog");
  await groupModal.getByPlaceholder("新分组名称").fill("e2e导入分组");
  await groupModal.getByRole("button", { name: "添加分组" }).click();
  // 分组弹窗无关闭按钮，用 Esc 收起
  await groupModal.getByPlaceholder("新分组名称").press("Escape");

  // 建站点「旧名甲」：与 stub 配置第一条同 api（预置为"已存在"），分组 + 手动备注
  await page.getByRole("button", { name: /添加站点/ }).click();
  const siteModal = page.getByRole("dialog");
  await siteModal.getByPlaceholder("如：示例采集站").fill("旧名甲");
  // shadcn Select 是 Radix 组合框：点开展开，再点选项
  await siteModal.getByLabel("分组").click();
  await page.getByRole("option", { name: "e2e导入分组" }).click();
  await siteModal.getByPlaceholder("https://example.com/api.php/provide/vod").fill(
    "http://localhost:3198/import-a.php/provide/vod",
  );
  await siteModal.getByRole("textbox", { name: "备注" }).fill("手动备注");
  await siteModal.getByRole("button", { name: "确定" }).click();
  await expect(page.getByRole("row", { name: /旧名甲/ })).toBeVisible();

  /* 侧栏「配置管理 → 外部配置源」二级菜单直达外部源页 */
  await page.getByRole("link", { name: "外部源" }).click();

  // 新增外部源
  await page.getByRole("button", { name: /新增外部源/ }).click();
  const srcModal = page.getByRole("dialog");
  await srcModal.getByPlaceholder("如：儿童模式源").fill("e2e外部源");
  await srcModal.getByPlaceholder("https://example.com/config.json").fill(
    "http://localhost:3198/config.json",
  );
  await srcModal.getByRole("button", { name: "确定" }).click();
  const sourceRow = page.getByRole("row", { name: /e2e外部源/ });
  await expect(sourceRow).toBeVisible();

  // 地址级测活：成功写回站点数
  await sourceRow.getByRole("button", { name: /测活/ }).click();
  await expect(sourceRow.getByText(/解析出 2 个站点/)).toBeVisible();

  // 查看 JSON（票 26）：服务端抓取原文，JSON 树中可见站点名
  await sourceRow.getByRole("button", { name: /查看.*配置 JSON/ }).click();
  const jsonDialog = page.getByRole("dialog");
  await expect(jsonDialog.getByTestId("config-json")).toBeVisible();
  await expect(jsonDialog.getByText("e2e导入站甲")).toBeVisible();
  await expect(jsonDialog.getByText(/来源：/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(jsonDialog).toBeHidden();

  // 从记录导入：进入解析子页（票 22，不再是弹窗），地址已带入
  await sourceRow.getByRole("button", { name: "导入", exact: true }).click();
  await expect(page.getByText("从配置导入")).toBeVisible();
  await expect(page.getByPlaceholder(/粘贴 TVBox 配置地址/)).toHaveValue(
    "http://localhost:3198/config.json",
  );
  await page.getByRole("button", { name: /解\s*析/ }).click();

  // 预览两条合法条目（票 23：只读展示）；甲与库内重复（已存在徽章、默认不勾）
  await expect(page.getByText("e2e导入站甲")).toBeVisible();
  await expect(page.getByText("e2e导入站乙")).toBeVisible();
  await expect(page.getByText(/已存在/)).toBeVisible();
  const checkA = page.getByRole("checkbox", { name: "选择 e2e导入站甲" });
  await expect(checkA).not.toBeChecked();
  const checkB = page.getByRole("checkbox", { name: "选择 e2e导入站乙" });
  await expect(checkB).toBeChecked();

  // 跳过条目默认折叠：只显示数量，展开后才渲染明细
  const skippedToggle = page.getByRole("button", { name: "已跳过 1 条" });
  await expect(skippedToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText(/e2e非法条目：type 必须是/)).toBeHidden();
  await skippedToggle.click();
  await expect(page.getByText(/e2e非法条目：type 必须是/)).toBeVisible();
  await skippedToggle.click();

  // 站点类型筛选：选 4 时无匹配行，切回 1 后恢复
  const typeFilter = page.getByRole("combobox", { name: "站点类型筛选" });
  await typeFilter.click();
  await page.getByRole("option", { name: "4 · JSON 扩展" }).click();
  await expect(page.getByText("e2e导入站甲")).toBeHidden();
  await typeFilter.click();
  await page.getByRole("option", { name: "1 · CMS JSON" }).click();
  await expect(page.getByText("e2e导入站甲")).toBeVisible();

  // 票 23：区块可折叠——折叠站点后条目隐藏，再展开恢复
  await page.getByRole("button", { name: /站点（2）/ }).click();
  await expect(page.getByText("e2e导入站甲")).toBeHidden();
  await page.getByRole("button", { name: /站点（2）/ }).click();
  await expect(page.getByText("e2e导入站甲")).toBeVisible();

  // 票 21/25：直播、解析器与 spider jar 区块可见，默认全勾（均为新条目）
  await expect(page.getByText(/直播（1）/)).toBeVisible();
  await expect(page.getByText(/解析器（1）/)).toBeVisible();
  await expect(page.getByText(/Spider jar（1）/)).toBeVisible();
  const checkLive = page.getByRole("checkbox", { name: "选择直播 e2e配置直播组" });
  await expect(checkLive).toBeChecked();
  const checkParse = page.getByRole("checkbox", { name: "选择解析器 e2e导入解析器" });
  await expect(checkParse).toBeChecked();
  const checkSpider = page.getByRole("checkbox", { name: /选择 spider e2e导入爬虫\.jar/ });
  await expect(checkSpider).toBeChecked();

  // 站点级批量测活：两条都是 stub maccms 上游 → 可用
  await page.getByRole("button", { name: /站点测活/ }).click();
  await expect(page.getByText(/可用 \d+ms/).first()).toBeVisible();

  // 勾选甲（= 覆盖更新），连同乙 + 直播 + 解析器 + spider 一起导入；成功后回到列表
  await checkA.check();
  await page.getByRole("button", { name: /导入所选/ }).click();
  await expect(page.getByRole("button", { name: /从地址导入/ })).toBeVisible();

  /* 断言直播分组、解析器与 spider jar 已落库 */
  await page.getByRole("link", { name: "直播" }).click();
  await expect(page.getByText("e2e配置直播组").first()).toBeVisible();
  await page.getByRole("link", { name: "解析" }).click();
  await expect(page.getByText("e2e导入解析器").first()).toBeVisible();
  await page.getByRole("link", { name: "Spider Jar" }).click();
  await expect(page.getByText("e2e导入爬虫.jar").first()).toBeVisible();

  /* 断言覆盖更新：甲改名进方案但没有冲掉分组与备注；乙是新导入 */
  await page.getByRole("link", { name: "站点" }).click();
  const rowA = page.getByRole("row", { name: /e2e导入站甲/ });
  await expect(rowA).toBeVisible();
  await expect(rowA.getByText("e2e导入分组")).toBeVisible();
  await expect(rowA.getByText("手动备注")).toBeVisible();
  await expect(page.getByRole("row", { name: /e2e导入站乙/ })).toBeVisible();

  /* 从地址导入（不保存直接用）+ 顺手保存为外部源，返回列表断言落库 */
  await page.getByRole("link", { name: "外部源" }).click();
  await page.getByRole("button", { name: /从地址导入/ }).click();
  await expect(page.getByPlaceholder(/粘贴 TVBox 配置地址/)).toHaveValue("");
  await page.getByPlaceholder(/粘贴 TVBox 配置地址/).fill("http://localhost:3198/config.json");
  await page.getByPlaceholder(/名称（选填/).fill("e2e临时收藏");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByRole("button", { name: /返回列表/ }).last().click();
  await expect(page.getByRole("row", { name: /e2e临时收藏/ })).toBeVisible();
});
