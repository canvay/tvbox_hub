import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";
import { test, expect, type Page } from "@playwright/test";

/**
 * #194 主人裁定（事项 49）3 处边界偏差收口：
 * ① 名称列统一 180px、地址列最小宽度、超宽表格固定列横滚
 * ② ResourceSites 检测记录表纳入统一口径（更新时间 / 健康状态 / 延迟 / 筛选）
 */

const PREFIX = "e2e194";

/** 当前主表格可见表头文案（按顺序） */
async function headers(page: Page): Promise<string[]> {
  return page.getByRole("columnheader").allInnerTexts();
}

async function headerIndex(page: Page, name: string): Promise<number> {
  return page.getByRole("columnheader", { name, exact: true }).evaluate((el) => {
    const cells = Array.from(el.closest("tr")?.children ?? []);
    return cells.indexOf(el);
  });
}

/** 表格实际横向滚动容器（table-auto 内层或外层 overflow-x-auto） */
async function scrollTableToEnd(page: Page): Promise<{ scrollLeft: number; left: number }> {
  const result = await page.evaluate(() => {
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-slot="table-container"], [data-slot="data-table-view"] > div.overflow-x-auto',
      ),
    ).filter((el) => el.querySelector("table") && el.scrollWidth > el.clientWidth);
    const container = candidates[0];
    if (!container) return { scrollLeft: 0, left: 0, scrollWidth: 0, clientWidth: 0 };
    container.scrollLeft = container.scrollWidth;
    return {
      scrollLeft: container.scrollLeft,
      left: container.getBoundingClientRect().left,
      scrollWidth: container.scrollWidth,
      clientWidth: container.clientWidth,
    };
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return result;
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
});

test("① 名称列统一 180px、地址列最小宽度，超宽表格勾选/名称/操作列固定且其余列横向滚动", async ({
  page,
}) => {
  const res = await page.request.post("/api/sites", {
    data: {
      name: `${PREFIX}宽度接口`,
      type: 1,
      url: "https://e2e194-width.example.com/provide/vod/api.php?extra=long",
    },
  });
  expect(res.status()).toBe(201);
  const siteId = ((await res.json()) as { id: number }).id;
  await page.setViewportSize({ width: 900, height: 720 });

  try {
    await clickNavLink(page, "影视接口");
    await page.getByRole("button", { name: "视图" }).click();
    await page.getByRole("menuitemcheckbox", { name: "所属站点" }).click();
    await page.keyboard.press("Escape");

    const nameHeader = page.getByRole("columnheader", { name: "名称", exact: true });
    const addressHeader = page.getByRole("columnheader", { name: "地址", exact: true });
    const headersBefore = await headers(page);
    const selectHeader = page.getByRole("columnheader").nth(0);
    const actionsHeader = page.getByRole("columnheader").nth(headersBefore.length - 1);

    // 名称列统一 180px，地址列吸收剩余宽度且有最小宽度（≥256px）
    expect((await nameHeader.boundingBox())?.width ?? 0).toBeCloseTo(180, 0);
    expect((await addressHeader.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(256);

    const before = {
      select: (await selectHeader.boundingBox())!,
      name: (await nameHeader.boundingBox())!,
      address: (await addressHeader.boundingBox())!,
      actions: (await actionsHeader.boundingBox())!,
    };

    const scrolled = await scrollTableToEnd(page);
    expect(scrolled.scrollLeft).toBeGreaterThan(0);

    const after = {
      select: (await selectHeader.boundingBox())!,
      name: (await nameHeader.boundingBox())!,
      address: (await addressHeader.boundingBox())!,
      actions: (await actionsHeader.boundingBox())!,
    };

    // 固定列位置不变，非固定列随滚动左移
    expect(Math.abs(after.select.x - before.select.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.name.x - before.name.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.actions.x - before.actions.x)).toBeLessThanOrEqual(1);
    expect(before.address.x - after.address.x).toBeGreaterThan(10);

    // 固定列有 sticky 定位与不透明背景，避免滚动内容透出
    for (const fixed of [selectHeader, nameHeader, actionsHeader]) {
      const style = await fixed.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { position: cs.position, backgroundColor: cs.backgroundColor };
      });
      expect(style.position).toBe("sticky");
      expect(style.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      expect(style.backgroundColor).not.toBe("transparent");
    }
  } finally {
    await page.request.delete(`/api/sites/${siteId}`).catch(() => {});
  }
});

test("① LiveSubscriptions 树形名称列统一 180px 且不吸收剩余宽度", async ({ page }) => {
  const groupRes = await page.request.post("/api/lives", {
    data: { name: `${PREFIX}树形分组` },
  });
  expect(groupRes.status()).toBe(201);
  const groupId = ((await groupRes.json()) as { id: number }).id;
  const channelRes = await page.request.post("/api/lives/channels", {
    data: { name: `${PREFIX}树形频道`, urls: ["http://localhost:3198/tree.m3u8"] },
  });
  expect(channelRes.status()).toBe(201);
  const channelId = ((await channelRes.json()) as { id: number }).id;
  await page.request.put(`/api/lives/channels/${channelId}/groups`, {
    data: { groupIds: [groupId] },
  });
  const subRes = await page.request.post("/api/live-subscriptions", {
    data: { name: `${PREFIX}树形订阅`, slug: "e2e194-tree" },
  });
  expect(subRes.status()).toBe(201);
  const subId = ((await subRes.json()) as { id: number }).id;
  await page.request.put(`/api/live-subscriptions/${subId}/groups`, {
    data: { groupIds: [groupId] },
  });

  try {
    await clickNavLink(page, "直播接口");
    await page.getByRole("button", { name: new RegExp(`${PREFIX}树形订阅`) }).click();
    await page.getByRole("button", { name: "编辑订阅" }).click();
    const nameHeader = page.getByRole("columnheader", { name: "名称", exact: true });
    await expect(nameHeader).toBeVisible();
    expect((await nameHeader.boundingBox())?.width ?? 0).toBeCloseTo(180, 0);
    const groupRow = page.getByRole("row", { name: new RegExp(`${PREFIX}树形分组`) });
    await expect(groupRow).toBeVisible();
    const nameCell = groupRow.getByRole("cell").nth(await headerIndex(page, "名称"));
    expect((await nameCell.boundingBox())?.width ?? 0).toBeCloseTo(180, 0);
  } finally {
    await page.request.delete(`/api/live-subscriptions/${subId}`).catch(() => {});
    await page.request.delete(`/api/lives/channels/${channelId}`).catch(() => {});
    await page.request.delete(`/api/lives/${groupId}`).catch(() => {});
  }
});

test("② ResourceSites 检测记录表：更新时间、健康状态筛选、延迟默认隐藏可开启且列序统一", async ({
  page,
}) => {
  const res = await page.request.post("/api/resource-sites", {
    data: { host: "127.0.0.1:3198", name: `${PREFIX}记录站点` },
  });
  expect(res.status()).toBe(201);
  const siteId = ((await res.json()) as { id: number }).id;

  try {
    await clickNavLink(page, "影视站点");
    const row = page.getByRole("row", { name: new RegExp(`${PREFIX}记录站点`) });
    await clickRowAction(page, row, "检测");
    await expect(row.getByText("可用")).toBeVisible();
    await row.getByRole("button", { name: "查看检测记录" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(`检测记录：${PREFIX}记录站点`)).toBeVisible();
    const dialogHeaders = () => dialog.getByRole("columnheader").allInnerTexts();
    expect(await dialogHeaders()).toEqual(["更新时间", "健康状态", "原因"]);

    // 健康状态筛选口径与统一规则一致
    await expect(dialog.getByRole("button", { name: "筛选：健康状态", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "筛选：健康状态", exact: true }).click();
    await dialog.getByRole("option", { name: /^失效/ }).click();
    await expect(dialog.getByText("还没有检测记录")).toBeVisible();
    await dialog.getByRole("button", { name: "重置" }).click();
    await expect(dialog.getByRole("cell").filter({ hasText: "可用" })).toBeVisible();

    // 延迟按 #212 独立成列、默认隐藏、视图菜单可开启，显示后紧邻健康状态右侧
    await dialog.getByRole("button", { name: "视图" }).click();
    const latencyItem = page.getByRole("menuitemcheckbox", { name: "延迟", exact: true });
    await expect(latencyItem).toBeVisible();
    await expect(latencyItem).toHaveAttribute("data-state", "unchecked");
    await latencyItem.click();
    await page.keyboard.press("Escape");
    expect(await dialogHeaders()).toEqual(["更新时间", "健康状态", "延迟", "原因"]);
    await expect(dialog.getByRole("cell").filter({ hasText: /\d+ms/ })).toBeVisible();
  } finally {
    await page.request.delete(`/api/resource-sites/${siteId}`).catch(() => {});
  }
});
