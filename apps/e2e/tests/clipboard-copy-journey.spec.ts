import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";
import { test, expect, type Page } from "@playwright/test";

const SLUG = "e2e-clip-sub";
const NAME = "e2e剪贴板订阅";

/** 模拟 navigator.clipboard 缺失（非安全上下文 / 浏览器限制），并留存原始 clipboard 以便校验真实剪贴板 */
async function disableClipboard(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __originalClipboard?: Clipboard }).__originalClipboard =
      navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      get: () => undefined,
    });
  });
}

/** 让 Clipboard API 与 execCommand 降级都失败，用于校验可见的失败反馈 */
async function breakCopy(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("permission denied")) },
    });
    document.execCommand = () => false;
  });
}

async function readClipboard(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const original = (window as unknown as { __originalClipboard?: Clipboard }).__originalClipboard;
    return (original ?? navigator.clipboard).readText();
  });
}

async function createSubscription(page: Page) {
  const res = await page.request.post("/api/live-subscriptions", {
    data: { name: NAME, slug: SLUG },
  });
  expect(res.status()).toBe(201);
  const created = (await res.json()) as { id: number };
  return created.id;
}

/** 打开直播方案页并选中测试订阅 */
async function openLiveSubscription(page: Page) {
  await clickNavLink(page, "直播接口");
  const item = page.getByRole("listitem").filter({ hasText: NAME });
  await expect(item).toBeVisible();
  await item.click({ position: { x: 12, y: 12 } });
  await expect(page.getByText(`订阅详情：${NAME}`)).toBeVisible();
  await expect(page.getByText("订阅地址（复制填入 TVBox）")).toBeVisible();
}

/** 打开配置接口方案页（默认方案） */
async function openDefaultProfile(page: Page) {
  await clickNavLink(page, "配置接口");
  await expect(page.getByText("输出地址（复制填入 TVBox）")).toBeVisible();
}

/** 收集页面未捕获异常，供每个用例断言无报错 */
function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test("#226 安全上下文：直播方案页与配置接口方案页地址可复制且给出成功提示", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const errors = trackErrors(page);
  const id = await createSubscription(page);

  try {
    await page.goto("/");
    await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

    await openLiveSubscription(page);
    const liveAddress = `${new URL(page.url()).origin}/api/live/s/${SLUG}.txt`;
    await expect(page.getByText(liveAddress, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "复制" }).click();
    await expect(page.getByText("订阅地址已复制")).toBeVisible();
    expect(await readClipboard(page)).toBe(liveAddress);

    await openDefaultProfile(page);
    const profileAddress = `${new URL(page.url()).origin}/api/config/repo.json`;
    await page.getByRole("button", { name: "复制" }).click();
    await expect(page.getByText("配置地址已复制")).toBeVisible();
    expect(await readClipboard(page)).toBe(profileAddress);

    expect(errors).toEqual([]);
  } finally {
    await page.request.delete(`/api/live-subscriptions/${id}`).catch(() => {});
  }
});

test("#226 navigator.clipboard 为 undefined：两页经降级复制成功且无未捕获异常", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await disableClipboard(page);
  const errors = trackErrors(page);
  const id = await createSubscription(page);

  try {
    await page.goto("/");
    await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

    await openLiveSubscription(page);
    const liveAddress = `${new URL(page.url()).origin}/api/live/s/${SLUG}.txt`;
    await page.getByRole("button", { name: "复制" }).click();
    expect(errors).toEqual([]);
    await expect(page.getByText("订阅地址已复制")).toBeVisible();
    expect(await readClipboard(page)).toBe(liveAddress);

    await openDefaultProfile(page);
    const profileAddress = `${new URL(page.url()).origin}/api/config/repo.json`;
    await page.getByRole("button", { name: "复制" }).click();
    await expect(page.getByText("配置地址已复制")).toBeVisible();
    expect(await readClipboard(page)).toBe(profileAddress);

    expect(errors).toEqual([]);
  } finally {
    await page.request.delete(`/api/live-subscriptions/${id}`).catch(() => {});
  }
});

test("#226 复制全链路失败：两页均给出可见失败反馈且无未捕获异常", async ({ page }) => {
  await breakCopy(page);
  const errors = trackErrors(page);
  const id = await createSubscription(page);

  try {
    await page.goto("/");
    await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

    await openLiveSubscription(page);
    await page.getByRole("button", { name: "复制" }).click();
    await expect(page.getByText("复制失败，请手动复制订阅地址")).toBeVisible();

    await openDefaultProfile(page);
    await page.getByRole("button", { name: "复制" }).click();
    await expect(page.getByText("复制失败，请手动复制配置地址")).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await page.request.delete(`/api/live-subscriptions/${id}`).catch(() => {});
  }
});

test("#226 回归：频道分组复制全部内容在 navigator.clipboard 缺失时仍可用", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await disableClipboard(page);
  const errors = trackErrors(page);
  const res = await page.request.post("/api/lives", { data: { name: "e2e剪贴板分组" } });
  expect(res.status()).toBe(201);
  const groupId = ((await res.json()) as { id: number }).id;

  try {
    await page.goto("/");
    await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
    await clickNavLink(page, "频道分组");
    await page.getByRole("checkbox", { name: "选择 e2e剪贴板分组" }).check();
    await page.getByRole("button", { name: "导出所选" }).click();
    const dialog = page.getByRole("dialog", { name: "导出直播源" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/仅含已选的 1 个分组/)).toBeVisible();
    await expect(dialog.locator("[data-slot=code-block-content]")).toContainText("e2e剪贴板分组");
    await dialog.getByRole("button", { name: "复制" }).click();
    await expect(page.getByText("已复制全部内容")).toBeVisible();
    expect(await readClipboard(page)).toContain("e2e剪贴板分组");
    expect(errors).toEqual([]);
  } finally {
    await page.request.delete(`/api/lives/${groupId}`).catch(() => {});
  }
});

test("#226 回归：CodeBlock 复制按钮在 navigator.clipboard 缺失时仍可用", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await disableClipboard(page);
  const errors = trackErrors(page);

  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
  await clickNavLink(page, "直播源");
  await page.getByRole("button", { name: "添加" }).click();
  // 用独占查询串避免与既有旅程的 /e2e-source.txt 唯一地址冲突（stub 忽略查询串）
  await page.getByLabel("订阅地址").fill("http://localhost:3198/e2e-source.txt?clip=226");
  await page.getByLabel("名称").fill("e2e剪贴板直播源");
  const createResponse = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/external-live-sources"),
  );
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const createdId = ((await (await createResponse).json()) as { id: number }).id;
  try {
    const row = page.locator("tbody tr", { hasText: "e2e剪贴板直播源" });
    await expect(row).toBeVisible();
    await clickRowAction(page, row, "查看");
    await expect(page.getByText("查看原文")).toBeVisible();
    const rawToggle = page.getByRole("button", { name: "查看原文" });
    await rawToggle.click();
    await expect(page.locator('[data-slot="code-block-content"]')).toContainText("e2e直播组");

    const copyButton = page.locator('[data-slot="code-block-copy-button"]');
    await copyButton.click();
    await expect(copyButton).toHaveAttribute("aria-label", "Copied");
    expect(await readClipboard(page)).toContain("e2e直播组");
    expect(errors).toEqual([]);
  } finally {
    await page.request.delete(`/api/external-live-sources/${createdId}`).catch(() => {});
  }
});
