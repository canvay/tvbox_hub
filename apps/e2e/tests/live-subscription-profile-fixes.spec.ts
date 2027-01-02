import { clickNavLink } from "./nav";
import { test, expect, type Page } from "@playwright/test";

/**
 * #225 直播方案编辑页展示缺陷回归：
 * 1. 「频道数 / 线路数」列左对齐；
 * 2. 只读态「名称」列紧贴左侧，不残留编辑态勾选列留白；
 * 3. 「频道数 / 线路数」数值完整可见、不被遮挡或截断；
 * 4. 默认直播方案添加频道组成员后，「查看内容」可见完整 TXT 文本。
 */

const PREFIX = "e2e225";

type SubscriptionFixture = {
  groupId: number;
  groupName: string;
  channelName: string;
  channelIds: number[];
};

async function createFixture(
  page: Page,
  tag: string,
  channelCount: number,
): Promise<SubscriptionFixture> {
  const groupName = `${PREFIX}${tag}频道组`;
  const channelName = `${PREFIX}${tag}频道`;
  const groupRes = await page.request.post("/api/lives", { data: { name: groupName } });
  expect(groupRes.status()).toBe(201);
  const { id: groupId } = (await groupRes.json()) as { id: number };
  const channelIds: number[] = [];
  for (let i = 1; i <= channelCount; i++) {
    const channelRes = await page.request.post("/api/lives/channels", {
      data: {
        name: `${channelName}${i}`,
        urls: [{ url: `http://localhost:3198/e2e225-${tag}-${i}.m3u8`, name: `线路${i}` }],
      },
    });
    expect(channelRes.status()).toBe(201);
    const { id } = (await channelRes.json()) as { id: number };
    channelIds.push(id);
    const assignRes = await page.request.put(`/api/lives/channels/${id}/groups`, {
      data: { groupIds: [groupId] },
    });
    expect(assignRes.status()).toBe(200);
  }
  return { groupId, groupName, channelName, channelIds };
}

async function createSubscriptionWithGroup(
  page: Page,
  tag: string,
  groupId: number,
): Promise<{ id: number; name: string }> {
  const name = `${PREFIX}${tag}订阅`;
  const subSlug = `e2e225-${tag.toLowerCase()}-sub`;
  const subRes = await page.request.post("/api/live-subscriptions", {
    data: { name, slug: subSlug },
  });
  expect(subRes.status()).toBe(201);
  const { id } = (await subRes.json()) as { id: number };
  const memberRes = await page.request.put(`/api/live-subscriptions/${id}/groups`, {
    data: { groupIds: [groupId] },
  });
  expect(memberRes.status()).toBe(200);
  return { id, name };
}

/** 清理用例夹具，避免污染同一分片后续用例的频道列表与分页 */
async function cleanupFixture(page: Page, fixture: SubscriptionFixture, subId?: number) {
  if (subId !== undefined) {
    await page.request.delete(`/api/live-subscriptions/${subId}`).catch(() => {});
  }
  for (const id of fixture.channelIds) {
    await page.request.delete(`/api/lives/channels/${id}`).catch(() => {});
  }
  await page.request.delete(`/api/lives/${fixture.groupId}`).catch(() => {});
}

/** 进入直播方案页并选中指定订阅，切到只读态（先进入编辑再取消以加载频道组成员表） */
async function openReadonlyTable(page: Page, subName: string) {
  await page.goto("/");
  await clickNavLink(page, "直播接口");
  await page.getByRole("listitem").filter({ hasText: subName }).click();
  await expect(page.getByText(`订阅详情：${subName}`)).toBeVisible();
  await page.getByRole("button", { name: "编辑订阅" }).click();
  await expect(page.getByRole("columnheader", { name: "频道数 / 线路数" })).toBeVisible();
  await page.getByRole("button", { name: "取消" }).click();
  await expect(page.getByText(`订阅详情：${subName}`)).toBeVisible();
}

async function probeHeaderAndCell(page: Page) {
  return page.evaluate(() => {
    const table = document.querySelector("table")!;
    const headers = Array.from(table.querySelectorAll("thead th"));
    const headerIndex = headers.findIndex((th) => th.textContent?.trim() === "频道数 / 线路数");
    const header = headers[headerIndex]!;
    const nameHeader = headers.find((th) => th.textContent?.trim() === "名称")!;
    const groupRow = document.querySelector('[data-testid^="subscription-group-row-"]')!;
    const cells = Array.from(groupRow.querySelectorAll("td"));
    const countCell = cells[headerIndex]!;
    const countContent = (countCell.querySelector("span, button") ?? countCell) as HTMLElement;
    const contentRect = countContent.getBoundingClientRect();
    const hit = document.elementFromPoint(
      contentRect.left + Math.min(8, contentRect.width / 2),
      contentRect.top + contentRect.height / 2,
    );
    return {
      headerAlign: getComputedStyle(header).textAlign,
      nameHeaderAlign: getComputedStyle(nameHeader).textAlign,
      cellAlign: getComputedStyle(countCell).textAlign,
      countText: countCell.textContent?.trim() ?? "",
      countMinWidth: getComputedStyle(countCell).minWidth,
      contentOverflow: getComputedStyle(countContent).textOverflow,
      contentScrollWidth: countContent.scrollWidth,
      contentClientWidth: countContent.clientWidth,
      hitInsideCountCell: hit ? countCell.contains(hit) : false,
      hitText: hit?.textContent?.trim() ?? "",
    };
  });
}

test("#225 频道数 / 线路数列在编辑态与只读态均左对齐", async ({ page }) => {
  const fixture = await createFixture(page, "A", 2);
  let subId: number | undefined;
  try {
    const sub = await createSubscriptionWithGroup(page, "A", fixture.groupId);
    subId = sub.id;
    await openReadonlyTable(page, sub.name);

    const readonly = await probeHeaderAndCell(page);
    expect(readonly.headerAlign).toBe(readonly.nameHeaderAlign);
    expect(readonly.cellAlign).toBe(readonly.nameHeaderAlign);

    await page.getByRole("button", { name: "编辑订阅" }).click();
    await expect(page.getByRole("columnheader", { name: "频道数 / 线路数" })).toBeVisible();
    const editing = await probeHeaderAndCell(page);
    expect(editing.headerAlign).toBe(editing.nameHeaderAlign);
    expect(editing.cellAlign).toBe(editing.nameHeaderAlign);
  } finally {
    await cleanupFixture(page, fixture, subId);
  }
});

test("#225 只读态名称列紧贴左侧，无编辑态勾选列留白与占位", async ({ page }) => {
  const fixture = await createFixture(page, "B", 1);
  let subId: number | undefined;
  try {
    const sub = await createSubscriptionWithGroup(page, "B", fixture.groupId);
    subId = sub.id;
    await openReadonlyTable(page, sub.name);

    const readonly = await page.evaluate(() => {
      const table = document.querySelector("table")!;
      const nameHeader = Array.from(table.querySelectorAll("thead th")).find(
        (th) => th.textContent?.trim() === "名称",
      )!;
      const cs = getComputedStyle(nameHeader);
      return {
        position: cs.position,
        left: cs.left,
        headerX: nameHeader.getBoundingClientRect().x,
        tableX: table.getBoundingClientRect().x,
        checkboxCount: document.querySelectorAll('[data-testid^="group-checkbox-"]').length,
        dragCount: document.querySelectorAll('[aria-label^="拖动排序 "]').length,
      };
    });
    expect(readonly.checkboxCount).toBe(0);
    expect(readonly.dragCount).toBe(0);
    expect(readonly.position === "static" || readonly.left === "0px").toBe(true);
    expect(readonly.headerX).toBeCloseTo(readonly.tableX, 0);

    // 编辑态仍保留勾选/拖拽列，名称列左偏移 = 勾选列宽 56px
    await page.getByRole("button", { name: "编辑订阅" }).click();
    await expect(page.locator('[data-testid^="group-checkbox-"]').first()).toBeVisible();
    const editingLeft = await page
      .getByRole("columnheader", { name: "名称", exact: true })
      .evaluate((el) => getComputedStyle(el).left);
    expect(editingLeft).toBe("56px");
  } finally {
    await cleanupFixture(page, fixture, subId);
  }
});

test("#225 频道数数值完整可见，不被名称列遮挡或截断", async ({ page }) => {
  const fixture = await createFixture(page, "C", 12);
  let subId: number | undefined;
  try {
    const sub = await createSubscriptionWithGroup(page, "C", fixture.groupId);
    subId = sub.id;
    await openReadonlyTable(page, sub.name);

    const readonly = await probeHeaderAndCell(page);
    expect(readonly.countText).toBe("12 个频道");
    // 宽度取自 columnWidth 令牌（min-w-64 / 256px），不依赖魔法数
    expect(readonly.countMinWidth).toBe("256px");
    expect(readonly.contentOverflow).not.toBe("ellipsis");
    expect(readonly.contentScrollWidth).toBeLessThanOrEqual(readonly.contentClientWidth + 1);
    expect(readonly.hitInsideCountCell, `命中了 ${readonly.hitText}`).toBe(true);

    await page.getByRole("button", { name: `展开频道组 ${fixture.groupName}` }).click();
    // 子行「1 条线路」同样完整可见
    const channelCountHit = await page.evaluate(() => {
      const row = document.querySelector('[data-testid^="channel-row-"]')!;
      const cells = Array.from(row.querySelectorAll("td"));
      const countCell = cells[cells.length - 1]!;
      const content = (countCell.querySelector("button, span") ?? countCell) as HTMLElement;
      const rect = content.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + 8, rect.top + rect.height / 2);
      return {
        text: countCell.textContent?.trim(),
        hitInside: hit ? countCell.contains(hit) : false,
      };
    });
    expect(channelCountHit.text).toBe("1 条线路");
    expect(channelCountHit.hitInside).toBe(true);
  } finally {
    await cleanupFixture(page, fixture, subId);
  }
});

test("#225 默认直播方案添加频道组成员后点击查看内容可见完整 TXT", async ({ page }) => {
  const fixture = await createFixture(page, "D", 1);
  const subs = (
    (await (await page.request.get("/api/live-subscriptions")).json()) as {
      items: Array<{ id: number; slug: string }>;
    }
  ).items;
  const defaultSub = subs.find((s) => s.slug === "default");
  expect(defaultSub).toBeDefined();
  const originalGroups = (
    (await (await page.request.get(`/api/live-subscriptions/${defaultSub!.id}/groups`)).json()) as {
      groupIds: number[];
    }
  ).groupIds;

  try {
    const memberRes = await page.request.put(`/api/live-subscriptions/${defaultSub!.id}/groups`, {
      data: { groupIds: [...originalGroups, fixture.groupId] },
    });
    expect(memberRes.status()).toBe(200);

    await page.goto("/");
    await clickNavLink(page, "直播接口");
    await expect(page.getByText("订阅详情：默认直播方案")).toBeVisible();
    await page.getByRole("button", { name: "查看内容" }).click();
    const txt = page.getByTestId("subscription-txt");
    await expect(txt).toContainText(`${fixture.groupName},#genre#`);
    await expect(txt).toContainText(
      `${fixture.channelName}1,http://localhost:3198/e2e225-D-1.m3u8$线路1`,
    );
  } finally {
    await page.request
      .put(`/api/live-subscriptions/${defaultSub!.id}/groups`, {
        data: { groupIds: originalGroups },
      })
      .catch(() => {});
    await cleanupFixture(page, fixture);
  }
});
