import { clickNavLink } from "./nav";
import { test, expect } from "@playwright/test";
import { clickRowAction, rowActionButton } from "./row-actions";

async function openApp(page: import("@playwright/test").Page) {
  await page.goto("/");
}

const SITE_HOST = "e2e-resource.example.com";
const SITE_NAME = "e2e资源站";

test("站点旅程：新建站点→接口按 host 匹配关联→删除站点只解绑接口", async ({ page }) => {
  await openApp(page);

  // 新建真实站点
  await clickNavLink(page, "影视站点");
  await page.getByRole("button", { name: "添加" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Host").fill(SITE_HOST);
  await dialog.getByLabel("站点名称").fill(SITE_NAME);
  await dialog.getByRole("button", { name: /确\s*定/ }).click();
  const siteRow = page.getByRole("row", { name: new RegExp(SITE_NAME) });
  await expect(siteRow).toBeVisible();
  // 影视站点列表移除「网址」列，改为点击「名称」新标签打开 https://host
  await expect(page.getByRole("columnheader", { name: "网址", exact: true })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "接口", exact: true })).toBeVisible();
  const nameLink = siteRow.getByRole("link", { name: new RegExp(SITE_NAME) });
  await expect(nameLink).toHaveAttribute("href", `https://${SITE_HOST}`);
  await expect(nameLink).toHaveAttribute("target", "_blank");
  await expect(nameLink).toHaveAttribute("rel", "noopener noreferrer");
  // 操作列去掉「记录」「接口」，改用「查看」
  await expect(siteRow.getByRole("button", { name: "记录", exact: true })).toHaveCount(0);
  await expect(siteRow.getByRole("button", { name: "接口", exact: true })).toHaveCount(0);
  await expect(rowActionButton(siteRow)).toBeVisible();

  // 名称允许重复；host 重复被拒
  await page.getByRole("button", { name: "添加" }).click();
  const sameNameDialog = page.getByRole("dialog");
  await sameNameDialog.getByLabel("Host").fill("other.example.com");
  await sameNameDialog.getByLabel("站点名称").fill(SITE_NAME);
  await sameNameDialog.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // 删除同名站点，避免干扰后续基于名称的定位
  const duplicateRow = page.getByRole("row", { name: new RegExp(SITE_NAME) }).last();
  await clickRowAction(page, duplicateRow, "删除");
  await page.getByRole("alertdialog").getByRole("button", { name: "确定" }).click();
  // 同 host 重复被拒
  await page.getByRole("button", { name: "添加" }).click();
  const hostDialog = page.getByRole("dialog");
  await hostDialog.getByLabel("Host").fill(SITE_HOST);
  await hostDialog.getByLabel("站点名称").fill("另一个名字");
  await hostDialog.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByText("host 已存在")).toBeVisible();
  await hostDialog.getByRole("button", { name: "取消" }).click();

  // 新增接口：接口 url 的 host 与站点一致 → 点「按 host 匹配」关联站点
  await clickNavLink(page, "影视接口");
  await page.getByRole("button", { name: "添加" }).click();
  const apiDialog = page.getByRole("dialog");
  await apiDialog.getByLabel("名称").fill("e2e归组接口");
  await apiDialog.getByLabel("接口地址").fill(`https://${SITE_HOST}/api.php/provide/vod`);
  // 等站点选项加载完成（下拉可见站点），再使用按 host 匹配按钮
  await apiDialog.locator("#site-owner").click();
  await expect(page.getByRole("option", { name: new RegExp(SITE_NAME) })).toBeVisible();
  await page.keyboard.press("Escape");
  await apiDialog.getByRole("button", { name: "按 host 匹配" }).click();
  await expect(apiDialog.locator("#site-owner")).toContainText(SITE_NAME);
  await apiDialog.getByRole("button", { name: /确\s*定/ }).click();
  const apiRow = page.getByRole("row", { name: /e2e归组接口/ });
  await expect(apiRow).toBeVisible();
  // #213：「所属站点」列默认隐藏，从视图菜单开启后校验关联展示
  await page.getByRole("button", { name: "视图" }).click();
  await page.getByRole("menuitemcheckbox", { name: "所属站点", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(apiRow.getByText(SITE_NAME)).toBeVisible();

  // 「接口」列数字可点击，弹出接口列表（站点名 + 关联接口）
  await clickNavLink(page, "影视站点");
  await siteRow.getByRole("button", { name: "1", exact: true }).click();
  const detailDialog = page.getByRole("dialog");
  await expect(detailDialog.getByText(`接口列表 · ${SITE_NAME}`)).toBeVisible();
  await expect(detailDialog.getByRole("row", { name: /e2e归组接口/ })).toBeVisible();
  await detailDialog.getByRole("button", { name: "关闭" }).click();

  // 操作列「查看」以只读站点抽屉查看站点信息与关联接口
  await clickRowAction(page, siteRow, "查看");
  const viewDrawer = page.getByTestId("resource-site-drawer");
  await expect(viewDrawer).toBeVisible();
  await expect(viewDrawer).toHaveAttribute("data-mode", "view");
  await expect(viewDrawer.getByRole("heading", { name: "查看站点" })).toBeVisible();
  await expect(viewDrawer.getByRole("link", { name: `https://${SITE_HOST}` })).toBeVisible();
  await expect(viewDrawer.getByText("e2e归组接口")).toBeVisible();
  await viewDrawer.locator('[data-slot="sheet-close"]').click();
  await expect(viewDrawer).toBeHidden();

  // 站点接口页「所属站点」列点击可查看对应站点接口列表（默认隐藏，视图菜单开启）
  await clickNavLink(page, "影视接口");
  await page.getByRole("button", { name: "视图" }).click();
  await page.getByRole("menuitemcheckbox", { name: "所属站点", exact: true }).click();
  await page.keyboard.press("Escape");
  await apiRow.getByRole("button", { name: SITE_NAME }).click();
  await expect(page.getByRole("dialog").getByText(`接口列表 · ${SITE_NAME}`)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "关闭" }).click();

  // 删除站点：接口保留但解除关联
  await clickNavLink(page, "影视站点");
  await clickRowAction(page, siteRow, "删除");
  await page.getByRole("alertdialog").getByRole("button", { name: "确定" }).click();
  await expect(siteRow).toHaveCount(0);

  await clickNavLink(page, "影视接口");
  await page.getByRole("button", { name: "视图" }).click();
  await page.getByRole("menuitemcheckbox", { name: "所属站点", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(apiRow.getByText("未关联")).toBeVisible();
});

test("站点旅程：勾选后批量检测与批量删除", async ({ page }) => {
  await openApp(page);
  await clickNavLink(page, "影视站点");

  // 「检测全部」按钮已移除，改为勾选后的批量操作
  await expect(page.getByRole("button", { name: "检测全部" })).toHaveCount(0);

  for (const [host, name] of [
    ["batch-a.example.com", "e2e批量甲"],
    ["batch-b.example.com", "e2e批量乙"],
  ]) {
    await page.getByRole("button", { name: "添加" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Host").fill(host);
    await dialog.getByLabel("站点名称").fill(name);
    await dialog.getByRole("button", { name: /确\s*定/ }).click();
  }

  const rowA = page.getByRole("row", { name: /e2e批量甲/ });
  const rowB = page.getByRole("row", { name: /e2e批量乙/ });
  await expect(rowA).toBeVisible();
  await expect(rowB).toBeVisible();
  await rowA.getByRole("checkbox").check();
  await rowB.getByRole("checkbox").check();

  const bulkBar = page.getByRole("toolbar", { name: /批量操作/ });
  await expect(bulkBar).toBeVisible();
  await expect(bulkBar.getByRole("button", { name: "批量检测" })).toBeVisible();

  await bulkBar.getByRole("button", { name: "批量删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "确定" }).click();
  await expect(rowA).toHaveCount(0);
  await expect(rowB).toHaveCount(0);
  await expect(bulkBar).toHaveCount(0);
});

test("配置输出旅程：关联站点的接口以站点名进入方案", async ({ page }) => {
  await openApp(page);

  await clickNavLink(page, "影视站点");
  await page.getByRole("button", { name: "添加" }).click();
  const siteDialog = page.getByRole("dialog");
  await siteDialog.getByLabel("Host").fill("display.example.com");
  await siteDialog.getByLabel("站点名称").fill("e2e展示站");
  await siteDialog.getByRole("button", { name: /确\s*定/ }).click();

  await clickNavLink(page, "影视接口");
  await page.getByRole("button", { name: "添加" }).click();
  const apiDialog = page.getByRole("dialog");
  await apiDialog.getByLabel("名称").fill("e2e展示接口");
  await apiDialog.getByLabel("接口地址").fill("https://display.example.com/api.php/provide/vod");
  await apiDialog.locator("#site-owner").click();
  await expect(page.getByRole("option", { name: /e2e展示站/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await apiDialog.getByRole("button", { name: "按 host 匹配" }).click();
  await expect(apiDialog.locator("#site-owner")).toContainText("e2e展示站");
  await apiDialog.getByRole("button", { name: /确\s*定/ }).click();

  const apiId = await page.evaluate(async () => {
    const res = await fetch("/api/sites");
    const body = (await res.json()) as { items: Array<{ id: number; name: string }> };
    return body.items.find((s) => s.name === "e2e展示接口")!.id;
  });
  const members = (await (await page.request.get("/api/profiles/default/members")).json()) as {
    siteIds: number[];
  };
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [...members.siteIds, apiId], channelIds: [], parseIds: [] },
  });
  const cfg = (await (await page.request.get("/api/config/repo.json")).json()) as {
    sites: Array<{ name: string }>;
  };
  expect(cfg.sites.some((s) => s.name === "e2e展示站")).toBe(true);
});

test("站点接口旅程：手动选择所属站点", async ({ page }) => {
  await openApp(page);

  await clickNavLink(page, "影视站点");
  await page.getByRole("button", { name: "添加" }).click();
  const siteDialog = page.getByRole("dialog");
  await siteDialog.getByLabel("Host").fill("manual.example.com");
  await siteDialog.getByLabel("站点名称").fill("e2e手动站点");
  await siteDialog.getByRole("button", { name: /确\s*定/ }).click();

  await clickNavLink(page, "影视接口");
  await page.getByRole("button", { name: "添加" }).click();
  const apiDialog = page.getByRole("dialog");
  await apiDialog.getByLabel("名称").fill("e2e手动关联接口");
  await apiDialog.getByLabel("接口地址").fill("https://unrelated.example.com/api.php/provide/vod");
  await apiDialog.locator("#site-owner").click();
  await page.getByRole("option", { name: /e2e手动站点/ }).click();
  await apiDialog.getByRole("button", { name: /确\s*定/ }).click();

  const apiRow = page.getByRole("row", { name: /e2e手动关联接口/ });
  await expect(apiRow).toBeVisible();
  // #213：「所属站点」列默认隐藏，从视图菜单开启后校验关联展示
  await page.getByRole("button", { name: "视图" }).click();
  await page.getByRole("menuitemcheckbox", { name: "所属站点", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(apiRow.getByText("e2e手动站点")).toBeVisible();
});

test("影视站点列表：移除网址列与筛选，点名称新标签打开 https://host 且不触发抽屉/编辑", async ({
  page,
  context,
}) => {
  const host = "e2e-name-link.example.com";
  const name = "e2e名称链接站点";
  const longName = `${name}${"一二三四五六七八九十".repeat(6)}`;
  const created = await page.request.post("/api/resource-sites", {
    data: { host, name: longName },
  });
  expect(created.status()).toBe(201);
  const siteId = ((await created.json()) as { id: number }).id;

  try {
    await page.goto("/");
    await clickNavLink(page, "影视站点");
    const row = page.getByRole("row", { name: new RegExp(name) });
    await expect(row).toBeVisible();

    // 网址列、视图菜单中的网址列开关与按网址筛选一并移除，不改为名称匹配覆盖
    await expect(page.getByRole("columnheader", { name: "网址", exact: true })).toHaveCount(0);
    await expect(row).not.toContainText(host);
    await page.getByRole("button", { name: "视图" }).click();
    await expect(page.getByRole("menuitemcheckbox", { name: "网址" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    const search = page.getByPlaceholder("按站点名称搜索");
    await search.fill(host);
    await expect(row).toHaveCount(0);
    await search.fill("");
    await expect(row).toBeVisible();

    // 名称列：图标与名称同在可点击链接内；限长省略号 + 悬停完整名称，地址由 href 承载
    const nameLink = row.getByRole("link", { name: new RegExp(name) });
    await expect(nameLink).toHaveAttribute("href", `https://${host}`);
    await expect(nameLink).toHaveAttribute("target", "_blank");
    await expect(nameLink).toHaveAttribute("rel", "noopener noreferrer");
    await expect(nameLink).toHaveAttribute("title", longName);
    await expect(nameLink.locator("span[title]").first()).toBeVisible();
    const textEl = nameLink.locator("span[title]", { hasText: longName }).first();
    await expect(textEl).toHaveAttribute("title", longName);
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

    // 点击名称仅新标签打开 https://host，不触发详情抽屉 / 编辑等其他动作
    await context.route(`https://${host}/**`, (route) =>
      route.fulfill({ status: 200, body: "ok" }),
    );
    const popupPromise = context.waitForEvent("page");
    await nameLink.click();
    const popup = await popupPromise;
    await popup.waitForLoadState("domcontentloaded");
    expect(popup.url()).toBe(`https://${host}/`);
    await popup.close();
    await expect(page.getByTestId("resource-site-drawer")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row).toBeVisible();
  } finally {
    await page.request.delete(`/api/resource-sites/${siteId}`).catch(() => {});
  }
});
