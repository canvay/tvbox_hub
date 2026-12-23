import { clickNavLink } from "./nav";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { clickRowAction } from "./row-actions";

/**
 * 数据身份与共享列旅程（#184 / #198）：
 * - 手动新建的条目来源显示「手动添加」；
 * - 来源可在编辑表单里修改（改成从某个外部数据源导入）；
 * - 清空来源的条目显示 ASCII `-`（text-muted-foreground，无悬停提示），不显示成手动添加；
 * - 5 张列表只显示更新时间（短时间 MM-DD HH:mm，悬停完整时间），添加时间仍入库；
 * - 名称列（含编辑方案页双行名称列）限长省略号 + 悬停完整名称；
 * - 备注列从列表与视图菜单彻底移除，备注字段仍在库中、详情 / 编辑可查看修改。
 */

const SOURCE_LABEL = "导入 · e2e来源配置";
// 避免包含「名称」等常见表单 label 词，以免干扰同分片其他用例的 getByLabel 定位
const LONG_NAME = `e2e超长标题用于省略号与悬停完整内容展示${"一二三四五六七八九十".repeat(2)}`;

/** 列头在行内的下标，用于精确定位单元格 */
async function columnIndex(page: Page, title: string): Promise<number> {
  return page.getByRole("columnheader", { name: title, exact: true }).evaluate((el) => {
    const cells = Array.from(el.closest("tr")?.children ?? []);
    return cells.indexOf(el);
  });
}

/** 列表「时间」列：只显示更新时间短时间（MM-DD HH:mm），悬停完整时间，不显示添加时间与相对时间 */
async function expectTimeCell(row: ReturnType<Page["getByRole"]>, timeIndex: number) {
  const cell = row.getByRole("cell").nth(timeIndex);
  const text = (await cell.innerText()).trim();
  expect(text).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/);
  await expect(cell).not.toContainText("添加");
  await expect(cell).not.toContainText("更新");
  const title = await cell.getByText(text, { exact: true }).getAttribute("title");
  expect(title).toMatch(/^\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}:\d{2}$/);
}

/** 列表「来源」空值：ASCII `-`、text-muted-foreground、无悬停提示 */
async function expectEmptySource(row: ReturnType<Page["getByRole"]>, sourceIndex: number) {
  const cell = row.getByRole("cell").nth(sourceIndex);
  const dash = cell.getByText("-", { exact: true });
  await expect(dash).toBeVisible();
  await expect(dash).toHaveClass(/text-muted-foreground/);
  await expect(dash).not.toHaveClass(/text-subtle/);
  await expect(dash).not.toHaveAttribute("title");
  await expect(cell).not.toHaveAttribute("title");
  await expect(cell).not.toContainText("—");
  await expect(cell).not.toContainText("手动添加");
}

/** 断言名称元素限长省略、不换行撑高行高，悬停提示为完整名称 */
async function expectTruncatedName(el: Locator, fullName: string) {
  await expect(el).toHaveAttribute("title", fullName);
  const style = await el.evaluate((node) => {
    const cs = getComputedStyle(node);
    return {
      textOverflow: cs.textOverflow,
      whiteSpace: cs.whiteSpace,
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
      height: node.getBoundingClientRect().height,
    };
  });
  expect(style.textOverflow).toBe("ellipsis");
  expect(style.whiteSpace).toBe("nowrap");
  expect(style.scrollWidth).toBeGreaterThan(style.clientWidth);
  expect(style.height).toBeLessThan(28);
}

/** 断言列表与视图菜单里都没有「备注」列 */
async function expectNoRemarkColumn(page: Page) {
  await expect(page.getByRole("columnheader", { name: "备注" })).toHaveCount(0);
  await page.getByRole("button", { name: "视图" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "备注" })).toHaveCount(0);
  await page.keyboard.press("Escape");
}

test("影视接口：显示来源与时间，编辑可修改来源，清空后显示 `-` 且无悬停提示", async ({ page }) => {
  // 一个外部数据源作为可选择的导入来源
  const configRes = await page.request.post("/api/external-configs", {
    data: {
      name: "e2e来源配置",
      url: "https://e2e.example.com/source.json",
      text: JSON.stringify({ sites: [] }),
    },
  });
  expect(configRes.status()).toBe(201);
  const configId = ((await configRes.json()) as { id: number }).id;

  // 手动新建的站点接口
  const siteRes = await page.request.post("/api/sites", {
    data: { name: "e2e来源接口", type: 1, url: "https://e2e.example.com/source/api.php" },
  });
  expect(siteRes.status()).toBe(201);
  const site = (await siteRes.json()) as {
    id: number;
    source: { kind: string } | null;
    listingStatus: string;
    createdAt: string;
  };
  // 新建记为手动添加，默认下架，添加时间仍入库
  expect(site.source?.kind).toBe("manual");
  expect(site.listingStatus).toBe("unlisted");
  expect(site.createdAt).toBeTruthy();

  await page.goto("/");
  await clickNavLink(page, "影视接口");
  const row = page.getByRole("row", { name: /e2e来源接口/ });
  const sourceIndex = await columnIndex(page, "来源");
  const timeIndex = await columnIndex(page, "时间");
  await expect(row.getByText("手动添加", { exact: true })).toBeVisible();
  await expectTimeCell(row, timeIndex);
  await expectNoRemarkColumn(page);

  // 编辑表单里把来源改成「导入 · e2e来源配置」
  await clickRowAction(page, row, "编辑");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "来源" })).toBeVisible();
  await dialog.getByRole("combobox", { name: "来源" }).click();
  await page.getByRole("option", { name: SOURCE_LABEL, exact: true }).click();
  await dialog.getByRole("button", { name: "确定" }).click();
  await expect(row.getByText(SOURCE_LABEL, { exact: true })).toBeVisible();

  const afterEdit = (await (await page.request.get("/api/sites")).json()) as {
    items: Array<{ id: number; source: { kind: string; ref: string; name: string } | null }>;
  };
  expect(afterEdit.items.find((item) => item.id === site.id)?.source).toEqual({
    kind: "import",
    ref: `external-config:${configId}`,
    name: "e2e来源配置",
  });

  // 清空来源：列表显示 `-`（text-muted-foreground，无悬停提示）
  const clearRes = await page.request.put(`/api/sites/${site.id}`, { data: { source: null } });
  expect(clearRes.status()).toBe(200);
  await page.goto("/");
  await clickNavLink(page, "影视接口");
  const clearedRow = page.getByRole("row", { name: /e2e来源接口/ });
  await expectEmptySource(clearedRow, sourceIndex);
});

test("站点、频道分组、直播频道、外部直播源的列表都显示来源与时间，且无备注列", async ({ page }) => {
  const create = async (path: string, data: unknown) => {
    const res = await page.request.post(path, { data });
    expect(res.status(), `${path}`).toBe(201);
    return (await res.json()) as { id: number; createdAt: string };
  };
  await create("/api/resource-sites", { host: "e2e-identity.example.com", name: "e2e来源站点" });
  await create("/api/lives", { name: "e2e来源分组" });
  await create("/api/lives/channels", {
    name: "e2e来源频道",
    urls: ["http://e2e-identity.example.com/live.m3u8"],
  });
  await create("/api/external-live-sources", {
    name: "e2e来源直播源",
    url: "https://e2e-identity.example.com/live.txt",
  });

  for (const [nav, rowName] of [
    ["影视站点", "e2e来源站点"],
    ["频道分组", "e2e来源分组"],
    ["直播频道", "e2e来源频道"],
    ["直播源", "e2e来源直播源"],
  ] as const) {
    await page.goto("/");
    await clickNavLink(page, nav);
    const row = page.getByRole("row", { name: new RegExp(rowName) });
    await expect(row).toBeVisible();
    await expect(row.getByText("手动添加", { exact: true })).toBeVisible();
    const timeIndex = await columnIndex(page, "时间");
    await expectTimeCell(row, timeIndex);
    await expect(page.getByRole("columnheader", { name: "来源" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "时间" })).toBeVisible();
    await expectNoRemarkColumn(page);
  }
});

test("5 张列表名称列限长省略号 + 悬停完整名称（含站点图标）", async ({ page }) => {
  const created = {
    site: await page.request.post("/api/sites", {
      data: { name: LONG_NAME, type: 1, url: "https://e2e-long.example.com/api.php" },
    }),
    resourceSite: await page.request.post("/api/resource-sites", {
      data: { host: "e2e-long.example.com", name: `${LONG_NAME}站点` },
    }),
    group: await page.request.post("/api/lives", { data: { name: `${LONG_NAME}分组` } }),
    channel: await page.request.post("/api/lives/channels", {
      data: {
        name: `${LONG_NAME}频道`,
        urls: ["http://e2e-long.example.com/live.m3u8"],
      },
    }),
    liveSource: await page.request.post("/api/external-live-sources", {
      data: { name: `${LONG_NAME}直播源`, url: "https://e2e-long.example.com/live.txt" },
    }),
  };
  const ids: Record<string, number> = {};
  for (const [key, res] of Object.entries(created)) {
    expect(res.status(), `${key}: ${await res.text()}`).toBe(201);
    ids[key] = ((await res.json()) as { id: number }).id;
  }

  try {
    for (const [nav, rowName, fullName] of [
      ["影视接口", LONG_NAME, LONG_NAME],
      ["影视站点", `${LONG_NAME}站点`, `${LONG_NAME}站点`],
      ["频道分组", `${LONG_NAME}分组`, `${LONG_NAME}分组`],
      ["直播频道", `${LONG_NAME}频道`, `${LONG_NAME}频道`],
      ["直播源", `${LONG_NAME}直播源`, `${LONG_NAME}直播源`],
    ] as const) {
      await page.goto("/");
      await clickNavLink(page, nav);
      const headerName = nav === "频道分组" ? "组名" : nav === "直播频道" ? "频道名" : "名称";
      const nameIndex = await columnIndex(page, headerName);
      const row = page.getByRole("row", { name: new RegExp(rowName) });
      await expect(row).toBeVisible();
      const cell = row.getByRole("cell").nth(nameIndex);
      // 名称列最大宽度沿用 columnWidth.name（w-48 = 192px），不挤压其他列
      expect((await cell.boundingBox())?.width ?? 999).toBeLessThanOrEqual(193);
      await expectTruncatedName(
        cell.locator("span[title]", { hasText: fullName }).first(),
        fullName,
      );
    }
  } finally {
    await page.request.delete(`/api/sites/${ids.site}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${ids.resourceSite}`).catch(() => {});
    await page.request.delete(`/api/lives/channels/${ids.channel}`).catch(() => {});
    await page.request.delete(`/api/lives/${ids.group}`).catch(() => {});
    await page.request.delete(`/api/external-live-sources/${ids.liveSource}`).catch(() => {});
  }
});

test("备注列彻底移除，但字段仍入库且详情 / 编辑可查看修改", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const siteRes = await page.request.post("/api/sites", {
    data: {
      name: "e2e备注接口",
      type: 1,
      url: "https://e2e-remark.example.com/api.php",
      remark: "e2e备注保留",
    },
  });
  expect(siteRes.status()).toBe(201);
  const siteId = ((await siteRes.json()) as { id: number }).id;

  const resourceRes = await page.request.post("/api/resource-sites", {
    data: { host: "e2e-remark.example.com", name: "e2e备注站点", remark: "e2e站点备注保留" },
  });
  expect(resourceRes.status()).toBe(201);
  const resourceId = ((await resourceRes.json()) as { id: number }).id;

  try {
    // 备注仍在库中
    const sites = (await (await page.request.get("/api/sites")).json()) as {
      items: Array<{ id: number; remark: string | null }>;
    };
    expect(sites.items.find((s) => s.id === siteId)?.remark).toBe("e2e备注保留");
    const resources = (await (await page.request.get("/api/resource-sites")).json()) as {
      items: Array<{ id: number; remark: string | null }>;
    };
    expect(resources.items.find((s) => s.id === resourceId)?.remark).toBe("e2e站点备注保留");

    // 影视接口：列表与视图菜单无备注列，编辑表单可查看与修改备注
    await clickNavLink(page, "影视接口");
    await expectNoRemarkColumn(page);
    const row = page.getByRole("row", { name: /e2e备注接口/ });
    await expect(row).not.toContainText("e2e备注保留");
    await clickRowAction(page, row, "编辑");
    await expect(page.getByRole("dialog").getByRole("textbox", { name: "备注" })).toHaveValue(
      "e2e备注保留",
    );
    await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

    // 影视站点：列表与视图菜单无备注列，详情可见备注、编辑表单可修改
    await clickNavLink(page, "影视站点");
    await expectNoRemarkColumn(page);
    const siteRow = page.getByRole("row", { name: /e2e备注站点/ });
    await expect(siteRow).not.toContainText("e2e站点备注保留");
    await clickRowAction(page, siteRow, "查看");
    await expect(page.getByText("e2e站点备注保留")).toBeVisible();
    // 详情同时可见添加时间与更新时间
    await expect(page.getByText(/^添加 \d{2}-\d{2} \d{2}:\d{2}$/)).toBeVisible();
    await expect(page.getByText(/^更新 \d{2}-\d{2} \d{2}:\d{2}$/)).toBeVisible();
    await page.getByRole("button", { name: "关闭" }).first().click();
    await clickRowAction(page, siteRow, "编辑");
    await expect(page.getByRole("textbox", { name: "备注" })).toHaveValue("e2e站点备注保留");
  } finally {
    await page.request.delete(`/api/sites/${siteId}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${resourceId}`).catch(() => {});
  }
});

test("编辑方案页双行名称列：两行均限长省略号 + 悬停完整名称", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  const longSiteName = `${LONG_NAME}真实站点`;
  const longInterfaceName = `${LONG_NAME}接口`;
  const resourceRes = await page.request.post("/api/resource-sites", {
    data: { host: "e2e-dualname.example.com", name: longSiteName },
  });
  expect(resourceRes.status()).toBe(201);
  const resourceId = ((await resourceRes.json()) as { id: number }).id;
  const interfaceRes = await page.request.post("/api/sites", {
    data: {
      name: longInterfaceName,
      type: 1,
      url: "https://e2e-dualname.example.com/api.php",
      siteId: resourceId,
    },
  });
  expect(interfaceRes.status()).toBe(201);
  const interfaceId = ((await interfaceRes.json()) as { id: number }).id;

  const profileRes = await page.request.post("/api/profiles", {
    data: { name: "e2e双行名称方案", slug: "e2e-dual-name" },
  });
  expect(profileRes.status()).toBe(201);
  const membersRes = await page.request.put("/api/profiles/e2e-dual-name/members", {
    data: { siteIds: [interfaceId], parseIds: [], liveMembers: [] },
  });
  expect(membersRes.status()).toBe(200);

  try {
    await clickNavLink(page, "配置接口");
    await page.getByRole("button", { name: /e2e双行名称方案/ }).click();
    await expect(page.getByText("方案详情：e2e双行名称方案")).toBeVisible();
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "影视站点" }).click();
    const row = page.getByTestId(`site-row-${interfaceId}`);
    await expect(row).toBeVisible();
    const nameCell = row.getByRole("cell").nth(await columnIndex(page, "名称"));
    await expectTruncatedName(
      nameCell.locator("span[title]", { hasText: longInterfaceName }).first(),
      longInterfaceName,
    );
    await expectTruncatedName(
      nameCell.locator("span[title]", { hasText: longSiteName }).first(),
      longSiteName,
    );
  } finally {
    await page.request.delete("/api/profiles/e2e-dual-name").catch(() => {});
    await page.request.delete(`/api/sites/${interfaceId}`).catch(() => {});
    await page.request.delete(`/api/resource-sites/${resourceId}`).catch(() => {});
  }
});
