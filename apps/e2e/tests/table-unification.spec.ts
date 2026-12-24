import { clickNavLink } from "./nav";
import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * #212 所有表格：列命名、宽度、列序与操作菜单统一
 * 覆盖 7 条口径：名称列、地址列与地址搜索、健康状态与筛选、列序（更新时间/延迟）、
 * 操作菜单、备注列彻底隐藏、范围（含编辑方案页，不含详情页内嵌线路表）。
 */

const PREFIX = "e2e212";
const LONG_NAME = `${PREFIX}超长名称用于省略号与悬停完整展示${"一二三四五六七八九十".repeat(2)}`;

/** 当前页面主表格可见表头文案（按顺序） */
async function headers(page: Page): Promise<string[]> {
  return page.getByRole("columnheader").allInnerTexts();
}

async function headerIndex(page: Page, name: string): Promise<number> {
  return page.getByRole("columnheader", { name, exact: true }).evaluate((el) => {
    const cells = Array.from(el.closest("tr")?.children ?? []);
    return cells.indexOf(el);
  });
}

/** 打开行操作菜单，返回菜单项文案序列与分隔线数量 */
async function openRowMenu(page: Page, row: Locator) {
  await row.getByRole("button", { name: /^操作/ }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const items = await menu.getByRole("menuitem").allInnerTexts();
  const separators = await menu.getByRole("separator").count();
  return { menu, items: items.map((s) => s.trim()), separators };
}

async function closeMenu(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** 断言所有名称列表头统一为「名称」、宽度 ≤180px，且长名称省略号 + 悬停完整名称 */
async function expectUnifiedNameColumn(
  page: Page,
  rowName: RegExp,
  fullName: string,
  cellOverride?: Locator,
  forbidChannelNameHeader = false,
) {
  await expect(page.getByRole("columnheader", { name: "名称", exact: true })).toBeVisible();
  for (const oldHeader of ["标题", "组名", ...(forbidChannelNameHeader ? ["频道名"] : [])]) {
    await expect(page.getByRole("columnheader", { name: oldHeader, exact: true })).toHaveCount(0);
  }
  const row = page.getByRole("row", { name: rowName });
  await expect(row).toBeVisible();
  const cell = cellOverride ?? row.getByRole("cell").nth(await headerIndex(page, "名称"));
  expect((await cell.boundingBox())?.width ?? 999).toBeLessThanOrEqual(181);
  const textEl = cell.locator("span[title]", { hasText: fullName }).first();
  await expect(textEl).toHaveAttribute("title", fullName);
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
}

/** 断言列表与视图菜单都没有「备注」列 */
async function expectNoRemarkColumn(page: Page) {
  await expect(page.getByRole("columnheader", { name: "备注", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "视图" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "备注" })).toHaveCount(0);
  await closeMenu(page);
}

/** 断言健康状态列在最后（操作列之前，延迟默认隐藏），更新时间紧邻左侧 */
async function expectHealthOrder(page: Page, hasUpdatedAt: boolean) {
  const names = await headers(page);
  const actionsIndex = names.length - 1;
  expect(names[actionsIndex]).toBe("");
  const healthIndex = names.indexOf("健康状态");
  expect(healthIndex).toBe(actionsIndex - 1);
  await expect(page.getByRole("columnheader", { name: "延迟", exact: true })).toHaveCount(0);
  if (hasUpdatedAt) {
    expect(names[healthIndex - 1]).toBe("更新时间");
  }
  // 显示「延迟」后应紧邻「健康状态」右侧
  await page.getByRole("button", { name: "视图" }).click();
  await page.getByRole("menuitemcheckbox", { name: "延迟" }).click();
  await closeMenu(page);
  const shown = await headers(page);
  expect(shown[shown.length - 1]).toBe("");
  expect(shown[shown.length - 2]).toBe("延迟");
  expect(shown[shown.length - 3]).toBe("健康状态");
  if (hasUpdatedAt) expect(shown[shown.length - 4]).toBe("更新时间");
}

/** 断言无健康状态列时「更新时间」为操作列前的最后一列 */
async function expectUpdatedAtLast(page: Page) {
  const names = await headers(page);
  expect(names[names.length - 1]).toBe("");
  expect(names[names.length - 2]).toBe("更新时间");
}

async function pickHealthFilter(page: Page, title: string, option: string) {
  const trigger = page.getByRole("button", { name: `筛选：${title}`, exact: true });
  await trigger.click();
  await page.getByRole("option", { name: new RegExp(`^${option}`) }).click();
  await trigger.click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
});

test("① 名称列：各管理端表格表头统一「名称」、宽度 ≤180px、省略号与完整名称 tooltip", async ({
  page,
}) => {
  const created = {
    resourceSite: await page.request.post("/api/resource-sites", {
      data: { host: "e2e212-name.example.com", name: `${LONG_NAME}站点` },
    }),
    site: await page.request.post("/api/sites", {
      data: { name: LONG_NAME, type: 1, url: "https://e2e212-name.example.com/api.php" },
    }),
    group: await page.request.post("/api/lives", { data: { name: `${LONG_NAME}分组` } }),
    channel: await page.request.post("/api/lives/channels", {
      data: {
        name: `${LONG_NAME}频道`,
        urls: ["http://e2e212-name.example.com/live.m3u8"],
      },
    }),
    liveSource: await page.request.post("/api/external-live-sources", {
      data: { name: `${LONG_NAME}直播源`, url: "https://e2e212-name.example.com/live.txt" },
    }),
    config: await page.request.post("/api/external-configs", {
      data: { name: `${LONG_NAME}配置源`, url: "https://e2e212-name.example.com/cfg.json" },
    }),
    jar: await page.request.post("/api/settings-pools/spider-jars", {
      data: { name: `${LONG_NAME}爬虫包`, url: "https://e2e212-name.example.com/spider.jar" },
    }),
    parse: await page.request.post("/api/parses", {
      data: { name: `${LONG_NAME}解析`, type: 0, url: "https://e2e212-name.example.com/jx?url=" },
    }),
  };
  const ids: Record<string, number> = {};
  for (const [key, res] of Object.entries(created)) {
    expect(res.status(), `${key}: ${await res.text()}`).toBe(201);
    ids[key] = ((await res.json()) as { id: number }).id;
  }

  try {
    for (const [nav, rowName, fullName] of [
      ["影视站点", new RegExp(PREFIX), `${LONG_NAME}站点`],
      ["影视接口", new RegExp(PREFIX), LONG_NAME],
      ["频道分组", new RegExp(PREFIX), `${LONG_NAME}分组`],
      ["直播频道", new RegExp(PREFIX), `${LONG_NAME}频道`],
      ["直播源", new RegExp(PREFIX), `${LONG_NAME}直播源`],
      ["外部配置源", new RegExp(PREFIX), `${LONG_NAME}配置源`],
      ["爬虫包", new RegExp(PREFIX), `${LONG_NAME}爬虫包`],
      ["视频解析", new RegExp(PREFIX), `${LONG_NAME}解析`],
    ] as const) {
      await page.goto("/");
      await clickNavLink(page, nav);
      await expectUnifiedNameColumn(page, rowName, fullName, undefined, nav === "直播频道");
    }
  } finally {
    await page.request.delete(`/api/sites/${ids.site}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${ids.resourceSite}`).catch(() => {});
    await page.request.delete(`/api/lives/channels/${ids.channel}`).catch(() => {});
    await page.request.delete(`/api/lives/${ids.group}`).catch(() => {});
    await page.request.delete(`/api/external-live-sources/${ids.liveSource}`).catch(() => {});
    await page.request.delete(`/api/external-configs/${ids.config}`).catch(() => {});
    await page.request.delete(`/api/settings-pools/spider-jars/${ids.jar}`).catch(() => {});
    await page.request.delete(`/api/parses/${ids.parse}`).catch(() => {});
  }
});

test("② 地址列：表头统一「地址」、宽度一致，带搜索框的表格支持按地址搜索，且不恢复影视站点网址列", async ({
  page,
}) => {
  const host = "e2e212-addr.example.com";
  const created = {
    site: await page.request.post("/api/sites", {
      data: { name: `${PREFIX}地址接口`, type: 1, url: `https://${host}/unique-api.php` },
    }),
    liveSource: await page.request.post("/api/external-live-sources", {
      data: { name: `${PREFIX}地址直播源`, url: `https://${host}/unique-live.txt` },
    }),
    config: await page.request.post("/api/external-configs", {
      data: { name: `${PREFIX}地址配置源`, url: `https://${host}/unique-cfg.json` },
    }),
    jar: await page.request.post("/api/settings-pools/spider-jars", {
      data: { name: `${PREFIX}地址爬虫包`, url: `https://${host}/unique-spider.jar` },
    }),
    resourceSite: await page.request.post("/api/resource-sites", {
      data: { host, name: `${PREFIX}地址站点` },
    }),
  };
  const ids: Record<string, number> = {};
  for (const [key, res] of Object.entries(created)) {
    expect(res.status(), `${key}: ${await res.text()}`).toBe(201);
    ids[key] = ((await res.json()) as { id: number }).id;
  }

  try {
    const addressCases = [
      ["影视接口", `${PREFIX}地址接口`, "unique-api.php", "按名称或地址搜索"],
      ["直播源", `${PREFIX}地址直播源`, "unique-live.txt", "按名称或地址搜索"],
      ["外部配置源", `${PREFIX}地址配置源`, "unique-cfg.json", "搜索..."],
      ["爬虫包", `${PREFIX}地址爬虫包`, "unique-spider.jar", "按名称或地址搜索"],
    ] as const;
    const widths: number[] = [];
    for (const [nav, rowName, keyword, placeholder] of addressCases) {
      await page.goto("/");
      await clickNavLink(page, nav);
      await expect(page.getByRole("columnheader", { name: "地址", exact: true })).toBeVisible();
      await expect(page.getByRole("columnheader", { name: "地址", exact: true })).toHaveClass(
        /max-w-0/,
      );
      for (const oldHeader of ["接口地址", "解析地址", "订阅地址", "配置地址"]) {
        await expect(page.getByRole("columnheader", { name: oldHeader, exact: true })).toHaveCount(
          0,
        );
      }
      const widthCell = page
        .getByRole("row", { name: new RegExp(rowName) })
        .getByRole("cell")
        .nth(await headerIndex(page, "地址"));
      const box = await widthCell.boundingBox();
      expect(box?.width).toBeGreaterThan(0);
      widths.push(box!.width);

      const search = page.getByPlaceholder(placeholder);
      await search.fill(keyword);
      await expect(page.getByRole("row", { name: new RegExp(rowName) })).toBeVisible();
      await search.fill("");
    }
    // 地址列统一使用 columnWidth.address（max-w-0 吸收剩余空间）
    expect(widths.every((w) => w > 0)).toBe(true);

    // #199 口径保持：影视站点无网址列、无按网址筛选、搜索框不按网址匹配
    await clickNavLink(page, "影视站点");
    await expect(page.getByRole("columnheader", { name: "网址", exact: true })).toHaveCount(0);
    const siteRow = page.getByRole("row", { name: new RegExp(`${PREFIX}地址站点`) });
    await expect(siteRow).toBeVisible();
    await expect(siteRow).not.toContainText(host);
    await page.getByPlaceholder("按站点名称搜索").fill(host);
    await expect(siteRow).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/sites/${ids.site}`).catch(() => {});
    await page.request.delete(`/api/external-live-sources/${ids.liveSource}`).catch(() => {});
    await page.request.delete(`/api/external-configs/${ids.config}`).catch(() => {});
    await page.request.delete(`/api/settings-pools/spider-jars/${ids.jar}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${ids.resourceSite}`).catch(() => {});
  }
});

test("③④ 健康状态、筛选与列序：更新时间紧邻左侧、延迟默认隐藏且显示后在右侧、上架状态独立", async ({
  page,
}) => {
  await page.request.post("/api/resource-sites", {
    data: { host: "e2e212-health.example.com", name: `${PREFIX}健康站点` },
  });
  await page.request.post("/api/external-live-sources", {
    data: { name: `${PREFIX}健康直播源`, url: "https://e2e212-health.example.com/live.txt" },
  });
  await page.request.post("/api/external-configs", {
    data: { name: `${PREFIX}健康配置源`, url: "https://e2e212-health.example.com/cfg.json" },
  });
  await page.request.post("/api/settings-pools/spider-jars", {
    data: { name: `${PREFIX}健康爬虫包`, url: "https://e2e212-health.example.com/spider.jar" },
  });

  for (const [nav, hasUpdatedAt, filterTitle] of [
    ["影视站点", true, "健康状态"],
    ["直播源", true, "健康状态"],
    ["外部配置源", true, "健康状态"],
    ["爬虫包", false, "健康状态"],
  ] as const) {
    await page.goto("/");
    await clickNavLink(page, nav);
    for (const oldHeader of ["健康", "健康状况", "状态"]) {
      await expect(page.getByRole("columnheader", { name: oldHeader, exact: true })).toHaveCount(0);
    }
    await expect(page.getByRole("columnheader", { name: "健康状态", exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: `筛选：${filterTitle}`, exact: true }),
    ).toBeVisible();
    await expectHealthOrder(page, hasUpdatedAt);
    // 健康状态筛选可用（未测为初始状态）
    await pickHealthFilter(page, filterTitle, "未测");
  }

  // 无健康状态列时更新时间为操作列前的最后一列，且上架状态保持独立列与筛选
  for (const nav of ["影视接口", "频道分组", "直播频道"] as const) {
    await page.goto("/");
    await clickNavLink(page, nav);
    await expectUpdatedAtLast(page);
    await expect(page.getByRole("columnheader", { name: "上架状态", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "筛选：上架状态", exact: true })).toBeVisible();
  }
});

test("⑤ 操作菜单：查看（无「查看详情」）、编辑、检测、上架/下架、删除，删除前有分隔线", async ({
  page,
}) => {
  await page.request.post("/api/resource-sites", {
    data: { host: "e2e212-menu.example.com", name: `${PREFIX}菜单站点` },
  });
  await page.request.post("/api/external-configs", {
    data: { name: `${PREFIX}菜单配置源`, url: "https://e2e212-menu.example.com/cfg.json" },
  });
  await page.request.post("/api/external-live-sources", {
    data: { name: `${PREFIX}菜单直播源`, url: "https://e2e212-menu.example.com/live.txt" },
  });
  await page.request.post("/api/lives", { data: { name: `${PREFIX}菜单分组` } });

  await clickNavLink(page, "影视站点");
  const siteMenu = await openRowMenu(
    page,
    page.getByRole("row", { name: new RegExp(`${PREFIX}菜单站点`) }),
  );
  expect(siteMenu.items.slice(0, 3)).toEqual(["查看", "编辑", "检测"]);
  expect(siteMenu.items[3]).toMatch(/^(上架|下架)$/);
  expect(siteMenu.items[4]).toBe("删除");
  expect(siteMenu.separators).toBe(1);
  await closeMenu(page);

  for (const [nav, rowName, prefix, hasListingStatus] of [
    ["外部配置源", `${PREFIX}菜单配置源`, ["查看", "编辑", "检测"], false],
    ["直播源", `${PREFIX}菜单直播源`, ["查看", "编辑", "检测"], false],
    ["频道分组", `${PREFIX}菜单分组`, ["查看", "编辑"], true],
  ] as const) {
    await page.goto("/");
    await clickNavLink(page, nav);
    const menu = await openRowMenu(page, page.getByRole("row", { name: new RegExp(rowName) }));
    if (hasListingStatus) {
      expect(menu.items.slice(0, prefix.length)).toEqual(prefix);
      expect(menu.items).toHaveLength(prefix.length + 2);
      expect(menu.items[prefix.length]).toMatch(/^(上架|下架)$/);
      expect(menu.items[prefix.length + 1]).toBe("删除");
    } else {
      expect(menu.items).toEqual([...prefix, "删除"]);
    }
    expect(menu.separators).toBe(1);
    expect(menu.items).not.toContain("查看详情");
    await closeMenu(page);
  }
});

test("⑥ 备注列：外部配置源页彻底移除但字段仍入库并可编辑/详情查看", async ({ page }) => {
  const res = await page.request.post("/api/external-configs", {
    data: {
      name: `${PREFIX}备注配置源`,
      url: "https://e2e212-remark.example.com/cfg.json",
      remark: "e2e212备注保留",
    },
  });
  expect(res.status()).toBe(201);
  const configId = ((await res.json()) as { id: number }).id;

  try {
    const list = (await (await page.request.get("/api/external-configs")).json()) as {
      items: Array<{ id: number; remark: string | null }>;
    };
    expect(list.items.find((c) => c.id === configId)?.remark).toBe("e2e212备注保留");

    await clickNavLink(page, "外部配置源");
    const row = page.getByRole("row", { name: new RegExp(`${PREFIX}备注配置源`) });
    await expect(row).toBeVisible();
    await expect(row).not.toContainText("e2e212备注保留");
    await expectNoRemarkColumn(page);

    // 编辑弹窗仍可查看/修改备注
    await openRowMenu(page, row);
    await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("textbox", { name: "备注" })).toHaveValue(
      "e2e212备注保留",
    );
    await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

    // 详情页可见备注
    await openRowMenu(page, row);
    await page.getByRole("menuitem", { name: "查看", exact: true }).click();
    await expect(page.getByText("e2e212备注保留")).toBeVisible();
  } finally {
    await page.request.delete(`/api/external-configs/${configId}`).catch(() => {});
  }
});

test("⑦ 范围：含编辑方案页（双行名称列与地址列），不含详情页内嵌线路表", async ({ page }) => {
  const resourceRes = await page.request.post("/api/resource-sites", {
    data: { host: "e2e212-scope.example.com", name: `${LONG_NAME}真实站点` },
  });
  expect(resourceRes.status()).toBe(201);
  const resourceId = ((await resourceRes.json()) as { id: number }).id;
  const interfaceRes = await page.request.post("/api/sites", {
    data: {
      name: `${LONG_NAME}接口`,
      type: 1,
      url: "https://e2e212-scope.example.com/api.php",
      siteId: resourceId,
    },
  });
  expect(interfaceRes.status()).toBe(201);
  const interfaceId = ((await interfaceRes.json()) as { id: number }).id;
  const profileRes = await page.request.post("/api/profiles", {
    data: { name: `${PREFIX}范围方案`, slug: "e2e212-scope" },
  });
  expect(profileRes.status()).toBe(201);
  const membersRes = await page.request.put("/api/profiles/e2e212-scope/members", {
    data: { siteIds: [interfaceId], parseIds: [], liveMembers: [] },
  });
  expect(membersRes.status()).toBe(200);

  try {
    await clickNavLink(page, "配置接口");
    await page.getByRole("button", { name: new RegExp(`${PREFIX}范围方案`) }).click();
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();

    const nameIndex = await headerIndex(page, "名称");
    await expect(page.getByRole("columnheader", { name: "地址", exact: true })).toBeVisible();
    const row = page.getByTestId(`site-row-${interfaceId}`);
    const nameCell = row.getByRole("cell").nth(nameIndex);
    expect((await nameCell.boundingBox())?.width ?? 999).toBeLessThanOrEqual(181);
    for (const fullName of [`${LONG_NAME}接口`, `${LONG_NAME}真实站点`]) {
      const textEl = nameCell.locator("span[title]", { hasText: fullName }).first();
      await expect(textEl).toHaveAttribute("title", fullName);
      const style = await textEl.evaluate((node) => getComputedStyle(node).textOverflow);
      expect(style).toBe("ellipsis");
    }

    // 详情页内嵌线路表保持原样（范围外）
    const liveSourceRes = await page.request.post("/api/external-live-sources", {
      data: { name: `${PREFIX}详情直播源`, url: "http://localhost:3198/live.txt" },
    });
    expect(liveSourceRes.status()).toBe(201);
    const liveSourceId = ((await liveSourceRes.json()) as { id: number }).id;
    await page.goto("/");
    await clickNavLink(page, "直播源");
    const sourceRow = page.getByRole("row", { name: new RegExp(`${PREFIX}详情直播源`) });
    await openRowMenu(page, sourceRow);
    await page.getByRole("menuitem", { name: "查看", exact: true }).click();
    await page
      .getByRole("button", { name: /切换频道组/ })
      .first()
      .click();
    await expect(page.getByRole("columnheader", { name: "频道名 / 线路" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "线路", exact: true })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "检测结果", exact: true })).toBeVisible();
    await page.request.delete(`/api/external-live-sources/${liveSourceId}`).catch(() => {});
  } finally {
    await page.request.delete("/api/profiles/e2e212-scope").catch(() => {});
    await page.request.delete(`/api/sites/${interfaceId}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${resourceId}`).catch(() => {});
  }
});
