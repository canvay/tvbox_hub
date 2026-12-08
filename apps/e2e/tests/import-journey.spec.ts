import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 导入旅程：粘贴配置地址 → 解析预览（含跳过警告）→ 勾选导入 → 自动测活
test("导入旅程：解析配置、勾选导入、站点自动测活", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  await page.getByRole("menuitem", { name: "站点管理" }).click();
  // antd 两字按钮自动插空格（「导 入」），用正则匹配
  await page.getByRole("button", { name: /导\s*入/ }).click();

  // 粘贴 stub 提供的配置地址并解析
  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await modal.getByPlaceholder(/粘贴 TVBox 配置地址/).fill("http://localhost:3198/config.json");
  await modal.getByRole("button", { name: /解\s*析/ }).click();

  // 预览列出两条合法条目（可编辑预览中站名是输入框值，用 toHaveValue 断言）
  await expect(modal.getByPlaceholder("站点名称").first()).toHaveValue("e2e导入站甲");
  await expect(modal.getByPlaceholder("站点名称").nth(1)).toHaveValue("e2e导入站乙");
  await expect(modal.getByText("部分条目已跳过")).toBeVisible();
  await expect(modal.getByText(/type 必须是/)).toBeVisible();

  // 预览可编辑：改第一条的名称，确认后按编辑值入库
  await modal.getByPlaceholder("站点名称").first().fill("e2e导入站甲改");

  // 默认已勾选非重复条目，直接导入
  await modal.getByRole("button", { name: /导入所选/ }).click();

  // 断言持久结果：弹窗关闭、行出现且自动测活为可用
  // （toast 只存活 3 秒不断言瞬态提示；备注列应标「导入」）
  await expect(modal).not.toBeVisible();
  const rowA = page.getByRole("row", { name: /e2e导入站甲改/ });
  const rowB = page.getByRole("row", { name: /e2e导入站乙/ });
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();
  await expect(rowA.getByText("可用")).toBeVisible();
  await expect(rowB.getByText("可用")).toBeVisible();
  // 备注「导入」用精确匹配（站名"e2e导入站甲改"也含"导入"二字）
  await expect(rowA.getByText("导入", { exact: true })).toBeVisible();
});
