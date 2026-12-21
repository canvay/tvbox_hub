import { clickNavLink } from "./nav";
import { clickRowAction } from "./row-actions";
import { test, expect } from "@playwright/test";

// 直播订阅旅程：频道/分组 → 订阅 → 方案引用（内置/外链）→ 输出校验
test("直播订阅：建组频道、组合订阅、方案内置与外链输出", async ({ page }) => {
  await page.goto("/");

  // 频道分组页建组，直播频道页建频道
  await clickNavLink(page, "频道分组");
  await page.getByRole("button", { name: "添加" }).click();
  await page.getByLabel("分组名称").fill("e2e订阅专属组");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const newGroupItem = page.getByRole("row", { name: /e2e订阅专属组/ });
  await expect(newGroupItem).toBeVisible();

  await clickNavLink(page, "直播频道");
  await page.getByRole("button", { name: "添加" }).click();
  await page.getByLabel("频道名称").fill("e2e订阅频道");
  await page
    .getByLabel("播放线路")
    .fill("http://localhost:3198/sub.m3u8$高清\nhttp://localhost:3198/sub2.m3u8$备用");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  await expect(page.getByRole("row", { name: /e2e订阅频道/ })).toBeVisible();

  // 频道分组页编辑抽屉：搜索频道库加入专属组
  await clickNavLink(page, "频道分组");
  await clickRowAction(page, newGroupItem, "编辑");
  const editDrawer = page.getByTestId("group-edit-drawer");
  await expect(editDrawer).toBeVisible();
  await editDrawer.getByTestId("open-add-channels").click();
  const addChannelView = editDrawer.getByTestId("channel-add-view");
  await expect(addChannelView).toBeVisible();
  await addChannelView.getByLabel("搜索频道库").fill("e2e订阅频道");
  await addChannelView.getByRole("checkbox", { name: "选择频道 e2e订阅频道" }).check();
  await editDrawer.getByTestId("channel-add-confirm").click();
  await expect(addChannelView).toBeHidden();
  await editDrawer.getByTestId("save-group-edit").click();
  await expect(editDrawer).toBeHidden();
  await expect(page.getByText(/已加入 1 个频道/)).toBeVisible();

  // 在专属组下追加两个待删除频道，用于编辑态单条删除与批量删除
  const groupsResp = (await (await page.request.get("/api/lives")).json()) as {
    items: Array<{ id: number; name: string }>;
  };
  const group1Id = groupsResp.items.find((g) => g.name === "e2e订阅专属组")!.id;
  const mkTempChannel = async (name: string) => {
    const res = await page.request.post("/api/lives/channels", {
      data: { name, urls: [{ url: `http://localhost:3198/${name}.m3u8` }] },
    });
    expect(res.status()).toBe(201);
    const channel = (await res.json()) as { id: number };
    await page.request.put(`/api/lives/channels/${channel.id}/groups`, {
      data: { groupIds: [group1Id] },
    });
    return channel;
  };
  const tempCh1 = await mkTempChannel("e2e待删频道甲");
  const tempCh2 = await mkTempChannel("e2e待删频道乙");
  const keepCh2 = await mkTempChannel("e2e订阅备用频道");
  const libraryResp = (await (await page.request.get("/api/lives/channels")).json()) as {
    items: Array<{ id: number; name: string }>;
  };
  const mainChannelId = libraryResp.items.find((c) => c.name === "e2e订阅频道")!.id;

  // 直播订阅：新建 + 抽屉搜索添加频道组
  const group2Res = await page.request.post("/api/lives", {
    data: { name: "e2e订阅第二组" },
  });
  expect(group2Res.status()).toBe(201);
  const group2 = (await group2Res.json()) as { id: number };
  const group3Res = await page.request.post("/api/lives", {
    data: { name: "e2e订阅待删组" },
  });
  expect(group3Res.status()).toBe(201);
  const group3 = (await group3Res.json()) as { id: number };

  await clickNavLink(page, "直播接口");
  await page.getByRole("button", { name: "新建订阅" }).click();
  await page.getByLabel("订阅名称").fill("e2e订阅");
  await page.getByLabel(/slug/).fill("e2e-sub");
  await page.getByRole("button", { name: /确\s*定/ }).click();
  const row = page.getByRole("listitem").filter({ hasText: "e2e订阅" });
  await expect(row).toBeVisible();
  // 主从布局：点列表项左侧选中它（避开右侧删除按钮），再进入编辑态
  await row.click({ position: { x: 12, y: 12 } });
  await expect(page.getByText("订阅详情：e2e订阅")).toBeVisible();
  await page.getByRole("button", { name: "编辑订阅" }).click();
  await page.getByTestId("add-subscription-groups").click();
  const groupDrawer = page.getByTestId("subscription-group-drawer");
  await groupDrawer.getByLabel("搜索频道组").fill("e2e订阅");
  await groupDrawer.getByRole("checkbox", { name: "选择频道组 e2e订阅专属组" }).check();
  await groupDrawer.getByRole("checkbox", { name: "选择频道组 e2e订阅第二组" }).check();
  await groupDrawer.getByRole("checkbox", { name: "选择频道组 e2e订阅待删组" }).check();
  await groupDrawer.getByTestId("subscription-group-add-confirm").click();
  await expect(groupDrawer).toBeHidden();

  // 频道组多级表格：组名 + 频道数，展开后子行展示频道名与线路数
  await expect(page.getByRole("columnheader", { name: "名称" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "频道数 / 线路数" })).toBeVisible();
  const groupRow1 = page.locator('[data-testid^="subscription-group-row-"]').first();
  await expect(groupRow1).toContainText("e2e订阅专属组");
  await expect(groupRow1).toContainText("4 个频道");
  await groupRow1.getByRole("button", { name: "展开频道组 e2e订阅专属组" }).click();
  const channelRows = page.locator('[data-testid^="channel-row-"]');
  await expect(channelRows.filter({ hasText: "e2e订阅频道" })).toContainText("2 条线路");
  await expect(channelRows.filter({ hasText: "e2e待删频道甲" })).toBeVisible();
  await expect(channelRows.filter({ hasText: "e2e待删频道乙" })).toBeVisible();

  // 点击线路数打开右侧抽屉：线路内容只读，仅可从频道剩余线路中增删
  const mainChannelRow = channelRows.filter({ hasText: "e2e订阅频道" });
  await mainChannelRow.getByRole("button", { name: "编辑 e2e订阅频道 的线路" }).click();
  const lineDrawer = page.getByTestId("channel-lines-drawer");
  await expect(lineDrawer).toBeVisible();
  await expect(lineDrawer.getByText("http://localhost:3198/sub.m3u8")).toBeVisible();
  await expect(lineDrawer.getByText("http://localhost:3198/sub2.m3u8")).toBeVisible();
  const backupLineItem = () => lineDrawer.getByRole("listitem").filter({ hasText: "备用" });
  await backupLineItem().getByRole("button", { name: "删除" }).click();
  // 删除后线路回到「添加线路」候选区，不再出现在已保留线路列表
  const sub2Candidate = lineDrawer
    .getByRole("listitem")
    .filter({ hasText: "http://localhost:3198/sub2.m3u8" });
  await expect(sub2Candidate).toHaveCount(1);
  await expect(sub2Candidate.getByRole("button", { name: "删除" })).toHaveCount(0);
  await lineDrawer.getByRole("checkbox", { name: "选择线路 备用" }).check();
  await lineDrawer.getByRole("button", { name: /^添加/ }).click();
  await expect(lineDrawer.getByText("http://localhost:3198/sub2.m3u8")).toBeVisible();
  // 已添加的线路支持拖动排序
  await backupLineItem().getByLabel("拖拽排序").dragTo(lineDrawer.getByRole("listitem").first());
  await expect(lineDrawer.getByRole("listitem").first()).toContainText("备用");
  await backupLineItem().getByRole("button", { name: "删除" }).click();
  await lineDrawer.getByTestId("save-channel-lines").click();
  await expect(lineDrawer).toBeHidden();
  await expect(mainChannelRow).toContainText("1 条线路");

  // 编辑态频道子行：单条删除 + 勾选批量删除（硬删并从所有分组移除）
  await page.getByTestId(`delete-channel-${group1Id}-${tempCh1.id}`).click();
  await expect(page.getByRole("alertdialog")).toContainText("e2e待删频道甲");
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page.getByTestId(`channel-row-${group1Id}-${tempCh1.id}`)).toHaveCount(0);
  await page.getByTestId(`channel-checkbox-${group1Id}-${tempCh2.id}`).check();
  await expect(page.getByText("已选 1 个频道")).toBeVisible();
  await page.getByTestId("batch-delete-channels").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page.getByTestId(`channel-row-${group1Id}-${tempCh2.id}`)).toHaveCount(0);
  await expect(groupRow1).toContainText("2 个频道");

  // 编辑态频道：在组内拖拽调整顺序（保存后持久化）
  const backupRow = page.getByTestId(`channel-row-${group1Id}-${keepCh2.id}`);
  const backupHandle = backupRow.getByLabel("拖动排序 e2e订阅备用频道");
  const mainRow = page.getByTestId(`channel-row-${group1Id}-${mainChannelId}`);
  await backupHandle.scrollIntoViewIfNeeded();
  const chFrom = await backupHandle.boundingBox();
  const chTo = await mainRow.boundingBox();
  await page.mouse.move(chFrom!.x + chFrom!.width / 2, chFrom!.y + chFrom!.height / 2);
  await page.mouse.down();
  await page.mouse.move(chTo!.x + chTo!.width / 2, chTo!.y + chTo!.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator(`[data-testid^="channel-row-${group1Id}-"]`).first()).toHaveAttribute(
    "data-testid",
    `channel-row-${group1Id}-${keepCh2.id}`,
  );

  // 编辑态频道组：勾选批量删除（从当前订阅移除）
  await page.getByTestId(`group-checkbox-${group3.id}`).check();
  await expect(page.getByText("已选 1 个频道组")).toBeVisible();
  await page.getByTestId("batch-delete-groups").click();
  await expect(page.getByRole("alertdialog")).toContainText("从当前订阅移除所选频道组？");
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page.getByTestId(`subscription-group-row-${group3.id}`)).toHaveCount(0);

  // 编辑态：拖拽调整顺序，再移除第二组
  const secondRow = page.getByTestId(`subscription-group-row-${group2.id}`);
  const dragHandle = secondRow.getByLabel("拖动排序 e2e订阅第二组");
  const targetRow = page
    .locator('[data-testid^="subscription-group-row-"]')
    .filter({ hasText: "e2e订阅专属组" });
  await dragHandle.scrollIntoViewIfNeeded();
  const from = await dragHandle.boundingBox();
  const to = await targetRow.boundingBox();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('[data-testid^="subscription-group-row-"]').first()).toContainText(
    "e2e订阅第二组",
  );
  await page.getByTestId(`remove-subscription-group-${group2.id}`).click();
  await expect(page.getByTestId(`subscription-group-row-${group2.id}`)).toHaveCount(0);

  await page.getByRole("button", { name: "保存" }).click();
  // 保存是两次串行 PUT（基本信息 + 频道组），toast 在两次成功后才发出；
  // 不等它就直接读 TXT 会抢在写库前，拿到空串（issue #109）
  await expect(page.getByText("订阅已保存")).toBeVisible();

  // 订阅地址公开可读
  const subTxt = await page.request.get("/api/live/s/e2e-sub.txt");
  const subTxtBody = await subTxt.text();
  expect(subTxtBody).toContain("e2e订阅频道");
  // 频道组内拖拽顺序已持久化：备用频道排在原频道之前
  expect(subTxtBody.indexOf("e2e订阅备用频道")).toBeLessThan(subTxtBody.indexOf("e2e订阅频道"));
  const groupsAfterSave = (await (await page.request.get("/api/lives")).json()) as {
    items: Array<{ id: number; channels: Array<{ id: number }> }>;
  };
  expect(groupsAfterSave.items.find((g) => g.id === group1Id)!.channels.map((ch) => ch.id)).toEqual(
    [keepCh2.id, mainChannelId],
  );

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
  expect(builtinCfg.lives[0]!.channels?.find((ch) => ch.name === "e2e订阅频道")!.urls[0]).toContain(
    "$高清",
  );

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
  expect(await (await page.request.get("/api/config/live.txt")).text()).not.toContain(
    "e2e订阅频道",
  );
  await page.request.put("/api/profiles/default/members", {
    data: {
      siteIds: [],
      parseIds: [],
      liveMembers: [{ kind: "subscription", id: sub.id, form: "builtin" }],
    },
  });
  expect(await (await page.request.get("/api/config/live.txt")).text()).toContain("e2e订阅频道");
});

test("直播方案主从列表：键盘可选择并显示删除操作", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();
  const res = await page.request.post("/api/live-subscriptions", {
    data: { name: "e2e键盘订阅", slug: "e2e-keyboard-sub" },
  });
  expect(res.status()).toBe(201);
  const created = (await res.json()) as { id: number };
  try {
    await clickNavLink(page, "直播接口");
    const item = page.getByRole("listitem").filter({ hasText: "e2e键盘订阅" });
    const selectButton = item.getByRole("button", { name: /e2e键盘订阅/ });
    const deleteButton = item.getByRole("button", { name: "删除" });

    await selectButton.focus();
    await expect(deleteButton.locator("..")).toHaveCSS("opacity", "1");
    await page.keyboard.press("Enter");
    await expect(page.getByText("订阅详情：e2e键盘订阅")).toBeVisible();
    await expect(selectButton).toHaveAttribute("aria-current", "true");
  } finally {
    await page.request.delete(`/api/live-subscriptions/${created.id}`).catch(() => {});
  }
});
