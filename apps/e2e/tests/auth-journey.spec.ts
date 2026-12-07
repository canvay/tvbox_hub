import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 登录页的共同前置：打开首页即应落在登录页（未登录守卫）
async function gotoLoginPage(page: import("@playwright/test").Page) {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
}

// AntD 会对两个汉字的按钮自动插空格（「登 录」），用正则容错
const LOGIN_BUTTON = /登\s*录/;

test("登录成功：进入概览并看到服务端状态正常", async ({ page }) => {
  await gotoLoginPage(page);
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: LOGIN_BUTTON }).click();

  await expect(page.getByText("服务端状态")).toBeVisible();
  await expect(page.getByText("正常", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();
});

test("登录失败：错误密码显示提示并留在登录页", async ({ page }) => {
  await gotoLoginPage(page);
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill("wrong-password");
  await page.getByRole("button", { name: LOGIN_BUTTON }).click();

  await expect(page.getByText("用户名或密码错误")).toBeVisible();
  await expect(page.getByText("请登录管理后台")).toBeVisible();
});

test("退出登录：回到登录页，刷新后仍需登录", async ({ page }) => {
  await gotoLoginPage(page);
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: LOGIN_BUTTON }).click();
  await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();

  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page.getByText("请登录管理后台")).toBeVisible();

  await page.reload();
  await expect(page.getByText("请登录管理后台")).toBeVisible();
});

test("未登录守卫：直访首页落到登录页", async ({ page }) => {
  await gotoLoginPage(page);
});
