import { clickNavLink } from "./nav";
import { test, expect, type Page } from "@playwright/test";

/**
 * #224 频道分组页「频道」列限长省略号与悬停完整频道名
 * 沿用 #200 / #198 / #213 口径：最大宽度走 columnWidth token、省略号截断、title 显示完整名称，
 * 不影响同行其他列与行高，且筛选 / 批量 / 点击看频道等既有功能保持可用。
 */

const PREFIX = "e2e224";
const SHORT_CHANNEL = `${PREFIX}短频道`;
const LONG_CHANNEL = `${PREFIX}超长频道名称用于验证省略号与悬停完整展示一二三四五六七八九十`;
type CreatedChannelFixture = { groupId: number; channelId: number };

async function columnIndex(page: Page, name: string): Promise<number> {
  return page.getByRole("columnheader", { name, exact: true }).evaluate((el) => {
    const cells = Array.from(el.closest("tr")?.children ?? []);
    return cells.indexOf(el);
  });
}

async function createGroupWithChannel(
  page: Page,
  groupName: string,
  channelName: string,
): Promise<CreatedChannelFixture> {
  const groupRes = await page.request.post("/api/lives", { data: { name: groupName } });
  expect(groupRes.status(), `创建频道组 ${groupName}`).toBe(201);
  const { id: groupId } = (await groupRes.json()) as { id: number };
  const channelRes = await page.request.post(`/api/lives/${groupId}/channels`, {
    data: { name: channelName, urls: ["http://localhost:3198/live-a.m3u8"] },
  });
  expect(channelRes.status(), `创建频道 ${channelName}`).toBe(201);
  const { id: channelId } = (await channelRes.json()) as { id: number };
  return { groupId, channelId };
}

async function cleanup(page: Page, ids: CreatedChannelFixture[]) {
  for (const { groupId, channelId } of ids) {
    await page.request.delete(`/api/lives/channels/${channelId}`).catch(() => {});
    await page.request.delete(`/api/lives/${groupId}`).catch(() => {});
  }
}

test("频道列长频道名限长省略号、悬停 tooltip 且不挤压同行其他列或撑高行高", async ({ page }) => {
  const shortGroup = `${PREFIX}短频道组`;
  const longGroup = `${PREFIX}长频道组`;
  const created: CreatedChannelFixture[] = [];
  try {
    // 基线：只有短频道名时的表格宽度与行高
    created.push(await createGroupWithChannel(page, shortGroup, SHORT_CHANNEL));
    await page.goto("/");
    await clickNavLink(page, "频道分组");
    const table = page.getByRole("table");
    const baselineTableWidth = (await table.boundingBox())?.width;
    const baselineRowHeight = (
      await page.getByRole("row", { name: new RegExp(shortGroup) }).boundingBox()
    )?.height;

    // 加入长频道名频道组后重新加载，与基线比对
    created.push(await createGroupWithChannel(page, longGroup, LONG_CHANNEL));
    await page.reload();

    const channelIdx = await columnIndex(page, "频道");
    const shortRow = page.getByRole("row", { name: new RegExp(shortGroup) });
    const longRow = page.getByRole("row", { name: new RegExp(longGroup) });
    await expect(shortRow).toBeVisible();
    await expect(longRow).toBeVisible();

    const longCell = longRow.getByRole("cell").nth(channelIdx);
    const shortCell = shortRow.getByRole("cell").nth(channelIdx);
    const longWidth = (await longCell.boundingBox())?.width ?? 999;
    // 上限直接取 columnWidth.channels 对应的表头 max-width，不在测试里写魔法数
    const maxWidth = await page
      .getByRole("columnheader", { name: "频道", exact: true })
      .evaluate((el) => parseFloat(getComputedStyle(el).maxWidth));
    expect(maxWidth).toBeGreaterThan(0);
    expect(longWidth).toBeLessThanOrEqual(maxWidth + 1);
    expect((await table.boundingBox())?.width).toBe(baselineTableWidth);

    const textEl = longCell.locator(`span[title="${LONG_CHANNEL}"]`).first();
    await expect(textEl).toHaveAttribute("title", LONG_CHANNEL);
    const style = await textEl.evaluate((node) => {
      const cs = getComputedStyle(node);
      return {
        textOverflow: cs.textOverflow,
        whiteSpace: cs.whiteSpace,
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
      };
    });
    expect(style.textOverflow).toBe("ellipsis");
    expect(style.whiteSpace).toBe("nowrap");
    expect(style.scrollWidth).toBeGreaterThan(style.clientWidth);

    // 行高与其他列宽度均不受长频道名影响
    const longBox = await longRow.boundingBox();
    const shortBox = await shortRow.boundingBox();
    expect(Math.abs((longBox?.height ?? 0) - (baselineRowHeight ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((shortBox?.height ?? 0) - (baselineRowHeight ?? 0))).toBeLessThanOrEqual(1);
    for (const header of ["密码", "上架状态", "来源", "更新时间"]) {
      const idx = await columnIndex(page, header);
      const a = (await longRow.getByRole("cell").nth(idx).boundingBox())?.width;
      const b = (await shortRow.getByRole("cell").nth(idx).boundingBox())?.width;
      expect(a, `${header} 列宽不应受长频道名影响`).toBe(b);
    }
    expect((await shortCell.boundingBox())?.width).toBe(longWidth);
  } finally {
    await cleanup(page, created);
  }
});

test("频道列点击弹窗、搜索筛选与批量选择回归", async ({ page }) => {
  const shortGroup = `${PREFIX}回归短频道组`;
  const longGroup = `${PREFIX}回归长频道组`;
  const created: CreatedChannelFixture[] = [];
  try {
    created.push(await createGroupWithChannel(page, shortGroup, SHORT_CHANNEL));
    created.push(await createGroupWithChannel(page, longGroup, LONG_CHANNEL));

    await page.goto("/");
    await clickNavLink(page, "频道分组");

    const longRow = page.getByRole("row", { name: new RegExp(longGroup) });
    await expect(longRow).toBeVisible();
    await longRow.getByRole("button", { name: new RegExp(`查看 ${longGroup} 的频道`) }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(LONG_CHANNEL, { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // 搜索筛选仍按频道组名称生效
    await page.getByPlaceholder("按分组名称搜索").fill(longGroup);
    await expect(longRow).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(shortGroup) })).toHaveCount(0);
    await page.getByPlaceholder("按分组名称搜索").fill("");

    // 勾选后批量操作条可用
    await longRow.getByRole("checkbox").check();
    await expect(page.getByRole("button", { name: "批量删除" })).toBeVisible();
    await longRow.getByRole("checkbox").uncheck();
  } finally {
    await cleanup(page, created);
  }
});
