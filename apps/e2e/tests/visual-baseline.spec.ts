import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * 关键页视觉回归基线（#159，ADR-0015）。
 * - Playwright 截图基线覆盖应用壳 + 关键页面（浅色 / 深色）；Storybook 仍是本地组件目录，不替代截图基线。
 * - 全量 E2E 通过 `pnpm test:e2e` 触发；只跑 / 更新视觉基线：
 *   `pnpm test:visual` / `pnpm test:visual:update`。
 * - 基线按平台生成（当前为 Windows Chromium），换平台、字体或浏览器版本时需重拍并说明原因。
 */
const FIXED_TIME = new Date("2026-12-21T02:00:00.000Z");
const FIXED_TIME_ISO = FIXED_TIME.toISOString();

test.use({
  viewport: { width: 1440, height: 900 },
  locale: "zh-CN",
  timezoneId: "Asia/Shanghai",
  colorScheme: "light",
});

const SCREENSHOT_OPTIONS = {
  animations: "disabled",
  caret: "hide",
  fullPage: true,
} as const;

/**
 * 固定视觉回归所用的页面数据：接口返回空池与默认方案的确定状态，
 * 避免全量 E2E 分片顺序、残留数据或实时时间导致截图漂移；认证仍走真实服务。
 */
const VISUAL_API: Record<string, unknown> = {
  "/api/ping": { status: "ok", serverTime: FIXED_TIME_ISO },
  "/api/auth/status": { usingDefaultPassword: false },
  "/api/settings/account": { username: "admin", usingDefaultPassword: false },
  "/api/resource-sites": { items: [] },
  "/api/lives": { items: [] },
  "/api/sites": { items: [] },
  "/api/external-configs": { items: [] },
  "/api/external-live-sources": { items: [] },
  "/api/settings-pools": { flags: [], wallpapers: [], spiderJars: [] },
  "/api/profiles": {
    items: [{ id: 1, name: "默认方案", slug: "default", wallpaperId: null, spiderId: null }],
  },
  "/api/profiles/pool-options": {
    flagValues: [],
    wallpapers: [],
    spiderJars: [],
    subscriptions: [],
  },
  "/api/profiles/1/members": {
    siteIds: [],
    parseIds: [],
    liveMembers: [],
    siteOverrides: [],
    flagValues: [],
  },
  "/api/parses": { items: [] },
};

async function prepareVisualPage(page: Page) {
  await page.clock.setFixedTime(FIXED_TIME);
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (route.request().method() === "GET" && pathname in VISUAL_API) {
      await route.fulfill({ json: VISUAL_API[pathname] });
      return;
    }
    await route.continue();
  });
}

async function openApp(page: Page) {
  await prepareVisualPage(page);
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
}

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

async function expectScreenshot(page: Page, name: string, options: { mask?: Locator[] } = {}) {
  await settle(page);
  await expect(page).toHaveScreenshot(name, { ...SCREENSHOT_OPTIONS, ...options });
}

test.describe("登录页", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("登录页视觉基线", async ({ page }) => {
    await prepareVisualPage(page);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "登录" })).toBeVisible();
    await expectScreenshot(page, "visual-login.png");
  });
});

test.describe("浅色关键页", () => {
  test("概览视觉基线", async ({ page }) => {
    await openApp(page);
    await page.goto("/#/overview");
    await expect(page.getByRole("heading", { name: "概览" })).toBeVisible();
    await expect(page.getByText("服务端时间：2026/12/21 10:00:00")).toBeVisible();
    await expect(page.locator(".recharts-wrapper").first()).toBeVisible();
    await expectScreenshot(page, "visual-overview.png");
  });

  test("影视接口页视觉基线", async ({ page }) => {
    await openApp(page);
    await page.goto("/#/sites");
    await expect(page.getByRole("heading", { name: "影视接口" })).toBeVisible();
    await expect(page.getByText("还没有站点接口——点右上角「添加」")).toBeVisible();
    await expectScreenshot(page, "visual-sites.png");
  });

  test("配置接口页视觉基线", async ({ page }) => {
    await openApp(page);
    await page.goto("/#/profiles");
    await expect(page.getByRole("heading", { name: "接口方案" })).toBeVisible();
    await expect(page.getByText("方案详情：默认方案")).toBeVisible();
    await expect(page.getByTestId("profile-name-view")).toHaveText("默认方案");
    // 输出地址包含随 E2E 分片变化的端口，遮罩掉该动态链接
    await expectScreenshot(page, "visual-profiles.png", {
      mask: [page.locator('a[href$="/api/config/repo.json"]')],
    });
  });

  test("设置页视觉基线", async ({ page }) => {
    await openApp(page);
    await page.goto("/#/settings");
    await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
    await expect(page.locator("#settings-username")).toHaveValue("admin");
    await expectScreenshot(page, "visual-settings.png");
  });
});

test.describe("深色主题关键页", () => {
  test.use({ colorScheme: "dark" });

  test("概览视觉基线（深色）", async ({ page }) => {
    await openApp(page);
    await page.goto("/#/overview");
    await expect(page.getByRole("heading", { name: "概览" })).toBeVisible();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator(".recharts-wrapper").first()).toBeVisible();
    await expectScreenshot(page, "visual-overview-dark.png");
  });

  test("设置页视觉基线（深色）", async ({ page }) => {
    await openApp(page);
    await page.goto("/#/settings");
    await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
    await expect(page.locator("#settings-username")).toHaveValue("admin");
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expectScreenshot(page, "visual-settings-dark.png");
  });
});
