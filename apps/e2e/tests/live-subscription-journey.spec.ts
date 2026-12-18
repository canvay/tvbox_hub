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
  await page.getByRole("link", { name: "直播分组" }).click();
  await page.getByRole("button", { name: "添加分组" }).click();
  await page.getByLabel("分组名称").fill("e2e订阅专属组");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const newGroupItem = page.getByRole("row", { name: /e2e订阅专属组/ });
  await expect(newGroupItem).toBeVisible();

  await page.getByRole("link", { name: "直播频道" }).click();
  await page.getByRole("button", { name: "添加频道" }).click();
  await page.getByLabel("频道名称").fill("e2e订阅频道");
  await page.getByLabel("线路 1 地址").fill("http://localhost:3198/sub.m3u8$高清");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: /e2e订阅频道/ })).toBeVisible();

  // 频道组详情页：从频道库加入专属组（分组归属的唯一维护入口）
  await page.getByRole("link", { name: "直播分组" }).click();
  await newGroupItem.getByRole("button", { name: /编\s*辑/ }).click();
  await page.getByRole("button", { name: /从频道库添加/ }).click();
  await page.getByLabel("搜索频道库").fill("e2e订阅频道");
  await page.getByLabel("添加 e2e订阅频道").check();
  await page.getByRole("button", { name: /添加 1 个/ }).click();
  await expect(page.getByText(/已加入 1 个频道/)).toBeVisible();

  // 直播订阅：新建 + 选频道组
  await page.getByRole("link", { name: "直播方案" }).click();
  await page.getByRole("button", { name: "新建订阅" }).click();
  await page.getByLabel("订阅名称").fill("e2e订阅");
  await page.getByLabel(/slug/).fill("e2e-sub");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.getByRole("listitem").filter({ hasText: "e2e订阅" });
  await expect(row).toBeVisible();
  // 主从布局：点列表项左侧选中它（避开右侧查看/删除按钮），再进入编辑态勾选频道组
  await row.click({ position: { x: 12, y: 12 } });
  await page.getByRole("button", { name: "编辑订阅" }).click();
  await page.getByLabel("添加 e2e订阅专属组").click();
  await page.getByRole("button", { name: "保存" }).click();
  // 保存是两次串行 PUT（基本信息 + 频道组），toast 在两次成功后才发出；
  // 不等它就直接读 TXT 会抢在写库前，拿到空串（issue #109）
  await expect(page.getByText("订阅已保存")).toBeVisible();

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
      parseIds: [],
      liveMembers: [{ kind: "subscription", id: sub.id, form: "builtin" }],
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
      parseIds: [],
      liveMembers: [{ kind: "subscription", id: sub.id, form: "external" }],
    },
  });
  const externalCfg = (await (await page.request.get("/api/config/repo.json")).json()) as {
    lives: Array<{ url: string }>;
  };
  expect(externalCfg.lives[0]!.url).toContain("/api/live/s/e2e-sub.txt");
  // 外链订阅不进 live.txt；改回内置形式后才输出频道内容
  expect(await (await page.request.get("/api/config/live.txt")).text()).not.toContain("e2e订阅频道");
  await page.request.put("/api/profiles/default/members", {
    data: {
      siteIds: [],
      parseIds: [],
      liveMembers: [{ kind: "subscription", id: sub.id, form: "builtin" }],
    },
  });
  expect(await (await page.request.get("/api/config/live.txt")).text()).toContain("e2e订阅频道");
});
