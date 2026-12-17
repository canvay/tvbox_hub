import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 直播订阅旅程：频道/分组 → 订阅 → 方案引用（内置/外链）→ 输出校验
test("直播订阅：建组频道、组合订阅、方案内置与外链输出", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  // 频道分组页建组，直播频道页建频道
  await page.getByRole("link", { name: "频道分组" }).click();
  await page.getByRole("button", { name: "添加分组" }).click();
  await page.getByLabel("分组名称").fill("e2e订阅专属组");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const newGroupItem = page.getByRole("row", { name: /e2e订阅专属组/ });
  await expect(newGroupItem).toBeVisible();

  await page.getByRole("link", { name: "直播频道" }).click();
  await page.getByRole("button", { name: "添加频道" }).click();
  await page.getByLabel("所属频道分组").selectOption({ label: "e2e订阅专属组" });
  await page.getByLabel("频道名称").fill("e2e订阅频道");
  await page.getByLabel(/播放线路/).fill("http://localhost:3198/sub.m3u8$高清");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: /e2e订阅频道/ })).toBeVisible();

  // 直播订阅：新建 + 选频道组
  await page.getByRole("link", { name: "直播订阅" }).click();
  await page.getByRole("button", { name: "新建订阅" }).click();
  await page.getByLabel("订阅名称").fill("e2e订阅");
  await page.getByLabel(/slug/).fill("e2e-sub");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.locator("tbody tr", { hasText: "e2e订阅" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "频道组" }).click();
  await page.getByRole("checkbox", { name: "选择分组 e2e订阅专属组" }).check();
  await page.getByRole("button", { name: "保存" }).click();

  // 订阅地址公开可读
  const subTxt = await page.request.get("/api/live/s/e2e-sub.txt");
  expect(await subTxt.text()).toContain("e2e订阅频道");

  const subs = (await (await page.request.get("/api/live-subscriptions")).json()) as {
    items: Array<{ id: number; slug: string }>;
  };
  const sub = subs.items.find((s) => s.slug === "e2e-sub")!;

  // 方案引用：内置形式
  await page.request.put("/api/profiles/default/members", {
    data: {
      siteIds: [],
      channelIds: [],
      parseIds: [],
      subscriptionIds: [sub.id],
      subscriptionForms: { [sub.id]: "builtin" },
    },
  });
  const builtinCfg = (await (await page.request.get("/api/config/repo.json")).json()) as {
    lives: Array<{ group?: string; channels?: Array<{ name: string; urls: string[] }> }>;
  };
  expect(builtinCfg.lives[0]!.group).toBe("e2e订阅专属组");
  expect(builtinCfg.lives[0]!.channels?.[0]!.urls[0]).toContain("$高清");

  // 方案引用：外链形式
  await page.request.put("/api/profiles/default/members", {
    data: {
      siteIds: [],
      channelIds: [],
      parseIds: [],
      subscriptionIds: [sub.id],
      subscriptionForms: { [sub.id]: "external" },
    },
  });
  const externalCfg = (await (await page.request.get("/api/config/repo.json")).json()) as {
    lives: Array<{ url: string }>;
  };
  expect(externalCfg.lives[0]!.url).toContain("/api/live/s/e2e-sub.txt");
  expect(await (await page.request.get("/api/config/live.txt")).text()).toContain("e2e订阅频道");
});
