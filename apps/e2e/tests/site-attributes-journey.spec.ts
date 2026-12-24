import { clickNavLink } from "./nav";
import { test, expect, type Page } from "@playwright/test";
import { clickRowAction } from "./row-actions";

async function openApp(page: Page) {
  await page.goto("/");
}

/** 关闭右上角 toast，避免浮层遮住右上角操作按钮 */
async function dismissToasts(page: Page) {
  await page.evaluate(() => {
    document
      .querySelectorAll<HTMLButtonElement>("[data-sonner-toast] button[data-close-button]")
      .forEach((button) => button.click());
  });
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
}

const NAME = "e2e属性站";

test("站点属性旅程：站点级属性 + 方案级展示/播放覆盖 → 配置输出", async ({ page }) => {
  await openApp(page);

  // 建一个 Jar 包，编辑站点时通过下拉绑定（jar 不再是站点表单里的自由文本）
  const jarRes = await page.request.post("/api/settings-pools/spider-jars", {
    data: { name: "e2e属性包", url: "https://e2e-attrs.example.com/spider.jar;md5;abc" },
  });
  expect(jarRes.status()).toBe(201);
  const jar = (await jarRes.json()) as { id: number };

  // 新增站点：Jar 包选项只对 Java 站点接口显示，故建一条 type=3 / spiderType=java 的接口
  await clickNavLink(page, "影视接口");
  await page.getByRole("button", { name: "添加" }).click();
  const add = page.getByRole("dialog");
  await add.getByLabel("名称", { exact: true }).fill(NAME);
  await add.locator("#site-type").click();
  await page.getByRole("option", { name: /3 · 爬虫源/ }).click();
  await add.getByLabel("接口地址").fill("csp_e2e_attrs");
  await expect(add.locator("#site-spider-type")).toContainText("Java JAR");
  await add.getByRole("button", { name: /确\s*定/ }).click();

  const row = page.getByRole("row", { name: new RegExp(NAME) });
  await clickRowAction(page, row, "编辑");
  const edit = page.getByRole("dialog");
  await edit.getByLabel("扩展参数（ext）").fill('{"flag":"ad"}');
  await edit.getByLabel("绑定的爬虫包（Java 爬虫源）").click();
  await page.getByRole("option", { name: /e2e属性包/ }).click();
  await edit.getByRole("button", { name: /确\s*定/ }).click();
  await expect(row).toBeVisible();

  const site = (await (await page.request.get("/api/sites")).json()) as {
    items: Array<{ id: number; name: string; ext: string; jarId: number | null }>;
  };
  const saved = site.items.find((s) => s.name === NAME)!;
  expect(saved.ext).toBe('{"flag":"ad"}');
  expect(saved.jarId).toBe(jar.id);

  // 加入默认方案
  const members = (await (await page.request.get("/api/profiles/default/members")).json()) as {
    siteIds: number[];
  };
  await page.request.put("/api/profiles/default/members", {
    data: { siteIds: [...members.siteIds, saved.id], channelIds: [], parseIds: [] },
  });

  // 方案里设置该站点的展示与播放覆盖
  await clickNavLink(page, "配置接口");
  // 等详情数据回填完成（回填 effect 会把编辑态重置回查看态），再进入编辑
  await expect(page.getByText(/方案详情：/)).toBeVisible();
  await page.getByTestId("edit-profile").click();
  await expect(page.getByText(/编辑方案：/)).toBeVisible();
  await page.getByPlaceholder("搜索站点成员（名称/地址）").fill(NAME);
  const siteRow = page.locator(`[data-testid='site-row-${saved.id}']`);
  // #193：搜索相关列与菜单隐藏列在表格中直接勾选
  const searchable = siteRow.getByRole("checkbox", { name: `全局搜索 ${NAME}` });
  await expect(searchable).toHaveAttribute("data-state", "checked");
  await searchable.click();
  await expect(searchable).toHaveAttribute("data-state", "unchecked");
  const hide = siteRow.getByRole("checkbox", { name: `菜单隐藏 ${NAME}` });
  await expect(hide).toHaveAttribute("data-state", "unchecked");
  await hide.click();
  await expect(hide).toHaveAttribute("data-state", "checked");

  await clickRowAction(page, siteRow, "站点设置");
  const override = page.getByRole("dialog");
  await override.getByLabel("分类白名单 / 重排序").fill("电影");
  await override.getByRole("button", { name: "添加" }).click();
  await override.getByLabel("展示风格（style）").click();
  await page.getByRole("option", { name: /rect/ }).click();
  await override.getByLabel("宽高比（ratio）").fill("1.5");
  await override.getByLabel("播放器内核").click();
  await page.getByRole("option", { name: /IJK/ }).click();
  await override
    .getByLabel("自定义解析地址（playerUrl）")
    .fill("https://e2e-attrs.example.com/parse");
  await override.getByRole("button", { name: /确\s*定/ }).click();
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案已保存")).toBeVisible();

  const cfg = (await (await page.request.get("/api/config/repo.json")).json()) as {
    sites: Array<Record<string, unknown>>;
  };
  const out = cfg.sites.find((s) => s.name === NAME)!;
  expect(out).toMatchObject({
    ext: '{"flag":"ad"}',
    jar: "https://e2e-attrs.example.com/spider.jar;md5;abc",
    style: '{"type":"rect","ratio":1.5}',
    categories: ["电影"],
    searchable: 0,
    hide: 1,
    playerType: 1,
    playerUrl: "https://e2e-attrs.example.com/parse",
  });

  // 展示风格切到 list 时仍可设置 ratio，并写入输出
  await dismissToasts(page);
  await page.getByTestId("edit-profile").click();
  await page.getByPlaceholder("搜索站点成员（名称/地址）").fill(NAME);
  await clickRowAction(page, siteRow, "站点设置");
  const overrideList = page.getByRole("dialog");
  await overrideList.getByLabel("展示风格（style）").click();
  await page.getByRole("option", { name: /list/ }).click();
  await overrideList.getByLabel("宽高比（ratio）").fill("2");
  await overrideList.getByRole("button", { name: /确\s*定/ }).click();
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案已保存").last()).toBeVisible();

  const cfgList = (await (await page.request.get("/api/config/repo.json")).json()) as {
    sites: Array<Record<string, unknown>>;
  };
  const outList = cfgList.sites.find((s) => s.name === NAME)!;
  expect(outList.style).toBe('{"type":"list","ratio":2}');
});
