import { test, expect, request as playwrightRequest } from "@playwright/test";
import { E2E_ADMIN, E2E_STORAGE_STATE } from "../playwright.config";

// 本文件的用例验证登录页与未登录守卫，需覆盖全局预登录的 storageState。
test.use({ storageState: { cookies: [], origins: [] } });

// 登录页的共同前置：打开首页即应落在登录页（未登录守卫）
async function gotoLoginPage(page: import("@playwright/test").Page) {
  await page.goto("/");
  await expect(page.getByText("请登录管理后台")).toBeVisible();
}

// AntD 会对两个汉字的按钮自动插空格（「登 录」），用正则容错
const LOGIN_BUTTON = /登\s*录/;

// 默认口令提示：E2E 服务端用测试夹具账密（非默认），拦截公开状态端点来覆盖提示的出现/消失
test("登录页默认口令提示：仅当后端标记为默认口令时显示", async ({ page }) => {
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({ json: { usingDefaultPassword: true } }),
  );
  await gotoLoginPage(page);
  await expect(page.getByText(/首次使用默认账号/)).toBeVisible();
  await expect(page.getByText(/admin123/)).toBeVisible();

  // 非默认口令时不显示
  await page.unroute("**/api/auth/status");
  await page.reload();
  await expect(page.getByText(/首次使用默认账号/)).toHaveCount(0);
});

test("登录成功：进入概览并看到服务端状态正常", async ({ page }) => {
  await gotoLoginPage(page);
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: LOGIN_BUTTON }).click();

  await expect(page.getByText("服务端状态")).toBeVisible();
  await expect(page.getByText("正常", { exact: true })).toBeVisible();
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  // 概览统计面板：四项数量卡片、两张分布图与刷新入口
  // 限定 main 内，避免命中侧栏导航的同名项
  const main = page.locator("main");
  for (const title of [
    "影视站点数量",
    "直播频道数量",
    "外部数据源数量",
    "外部直播源数量",
    "影视接口各类型数",
    "各频道分组频道数",
  ]) {
    await expect(main.getByText(title)).toBeVisible();
  }
  await expect(main.getByRole("button", { name: /刷\s*新/ })).toBeVisible();

  // 布局：整页不滚动，只有内容区可滚动。inset 外壳给固定 h-svh 的 main 加了下上外边距，
  // 文档高度会固定多出这部分外壳边距；除它之外不应再有整页溢出。
  const layout = await page.evaluate(() => {
    const main = document.querySelector("main")!;
    const style = getComputedStyle(main);
    return {
      mainOverflow: style.overflowY,
      shellMarginY: parseFloat(style.marginTop) + parseFloat(style.marginBottom),
      pageOverflow: document.documentElement.scrollHeight - window.innerHeight,
    };
  });
  expect(layout.mainOverflow).toBe("auto");
  expect(layout.pageOverflow).toBeLessThanOrEqual(layout.shellMarginY + 1);
});

test("登录页空提交：字段内联错误并关联无障碍属性", async ({ page }) => {
  await gotoLoginPage(page);
  await page.getByRole("button", { name: LOGIN_BUTTON }).click();

  for (const [label, message] of [
    ["用户名", "请输入用户名"],
    ["密码", "请输入密码"],
  ] as const) {
    const input = page.getByLabel(label, { exact: true });
    await expect(input).toHaveAttribute("aria-invalid", "true");
    const describedBy = await input.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const error = page.locator(`#${describedBy}`);
    await expect(error).toHaveAttribute("role", "alert");
    await expect(error).toHaveText(message);
  }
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
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  await page.getByTestId("account-menu-trigger").click();
  await page.getByTestId("menu-logout").click();
  await expect(page.getByText("请登录管理后台")).toBeVisible();

  await page.reload();
  await expect(page.getByText("请登录管理后台")).toBeVisible();
});

test("未登录守卫：直访首页落到登录页", async ({ page }) => {
  await gotoLoginPage(page);
});

test("账号菜单：点击左下角账号信息展开设置与退出登录，点外部收起", async ({ page }) => {
  await gotoLoginPage(page);
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: LOGIN_BUTTON }).click();
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const trigger = page.getByTestId("account-menu-trigger");
  // 页头不再有退出登录按钮，入口全在账号菜单
  await expect(page.getByRole("button", { name: "退出登录" })).toHaveCount(0);

  await trigger.click();
  await expect(page.getByTestId("menu-settings")).toBeVisible();
  await expect(page.getByTestId("menu-logout")).toHaveText("退出登录");

  // 点击菜单外部收起
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  await expect(page.getByTestId("menu-settings")).toHaveCount(0);
});

test("设置页改账密：旧会话失效，需用新账密重新登录", async ({ page }) => {
  const NEW_USER = "e2e新管理员";
  const NEW_PASS = "e2e-new-pass-2026";

  await gotoLoginPage(page);
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: LOGIN_BUTTON }).click();
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  // 进入设置页：左下角账号菜单 → 设置
  await page.getByTestId("account-menu-trigger").click();
  await page.getByTestId("menu-settings").click();
  await expect(page.getByRole("button", { name: "保存" })).toBeVisible();

  try {
    await page.getByLabel("当前密码").fill(E2E_ADMIN.password);
    await page.getByLabel("新用户名").fill(NEW_USER);
    await page.getByLabel("新密码").fill(NEW_PASS);
    await page.getByRole("button", { name: "保存" }).click();

    // 保存成功后跳回登录页并提示用新账密
    await expect(page.getByText("请登录管理后台")).toBeVisible();
    await expect(page.getByRole("status")).toContainText("请用新账密重新登录");

    // 旧账号已失效，新账密可登录
    await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
    await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
    await page.getByRole("button", { name: LOGIN_BUTTON }).click();
    await expect(page.getByText("用户名或密码错误")).toBeVisible();

    await page.getByPlaceholder("用户名").fill(NEW_USER);
    await page.getByPlaceholder("密码").fill(NEW_PASS);
    await page.getByRole("button", { name: LOGIN_BUTTON }).click();
    await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
  } finally {
    // 恢复夹具账密，避免影响后续用例（用新账密登录后在设置页改回）
    const relogin = await page.request.post("/api/auth/login", {
      data: { username: NEW_USER, password: NEW_PASS },
    });
    if (relogin.ok()) {
      const restore = await page.request.put("/api/settings/account", {
        data: {
          currentPassword: NEW_PASS,
          username: E2E_ADMIN.username,
          password: E2E_ADMIN.password,
        },
      });
      expect(restore.ok()).toBeTruthy();
      // 账密变更会递增凭据版本，预登录 cookie 随之失效；重写本分片的 storageState，
      // 否则后续用例会带着旧会话落到登录页。
      const ctx = await playwrightRequest.newContext({
        baseURL: `http://localhost:${process.env.E2E_API_PORT ?? 3199}`,
      });
      try {
        const reloginAgain = await ctx.post("/api/auth/login", {
          data: { username: E2E_ADMIN.username, password: E2E_ADMIN.password },
        });
        expect(reloginAgain.ok()).toBeTruthy();
        await ctx.storageState({ path: E2E_STORAGE_STATE });
      } finally {
        await ctx.dispose();
      }
    }
  }
});
