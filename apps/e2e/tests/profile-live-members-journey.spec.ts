import { clickNavLink } from "./nav";
import { test, expect } from "@playwright/test";

// 这是最重的一条旅程，全量跑时容易被 30s 默认超时截断在清理阶段，
// 残留方案会级联污染后续 profile 用例（issue #109）
test.setTimeout(60_000);

// 方案直播成员旅程：编辑器里添加频道组 / 外部直播源 / 直播方案，拖拽排序，校验输出
test("方案编辑直播：三类成员、拖拽排序与输出一致", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  // 准备三类候选：频道组（含频道）、外部直播源、直播订阅（含该频道组）
  const group = (await (
    await page.request.post("/api/lives", { data: { name: "e2e方案成员组" } })
  ).json()) as { id: number };
  const channel = (await (
    await page.request.post(`/api/lives/${group.id}/channels`, {
      data: {
        name: "e2e方案成员频道",
        urls: [{ url: "http://localhost:3198/member.m3u8" }],
      },
    })
  ).json()) as { id: number };
  // #188：方案制作仅上架频道组（且组内至少一个已上架频道）可选
  await page.request.post("/api/lives/channels/batch/listing-status", {
    data: { ids: [channel.id], listingStatus: "listed" },
  });
  await page.request.post("/api/lives/batch/listing-status", {
    data: { ids: [group.id], listingStatus: "listed" },
  });
  const external = (await (
    await page.request.post("/api/external-live-sources", {
      data: { name: "e2e方案外部源", url: "http://localhost:3198/e2e-ext.txt" },
    })
  ).json()) as { id: number };
  const sub = (await (
    await page.request.post("/api/live-subscriptions", {
      data: { name: "e2e方案订阅", slug: "e2e-profile-member-sub" },
    })
  ).json()) as { id: number };
  await page.request.put(`/api/live-subscriptions/${sub.id}/groups`, {
    data: { groupIds: [group.id] },
  });

  try {
    // 新建方案并进入编辑态
    await clickNavLink(page, "配置接口");
    await page.getByRole("button", { name: "新建方案" }).click();
    const createDialog = page.getByRole("dialog");
    await createDialog.getByLabel("方案名称").fill("e2e直播成员方案");
    await createDialog.getByLabel(/slug/).fill("e2e-live-members");
    const created = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/api/profiles"),
    );
    // 新建后 [selectedId] 的异步成员回填会 setMode("view")，等它完成再进编辑态，
    // 否则刚点开的编辑器会被回填关掉（issue #109）；两个监听都在点击前注册避免竞态
    const membersLoaded = page.waitForResponse(
      (r) => r.request().method() === "GET" && /\/api\/profiles\/\d+\/members/.test(r.url()),
    );
    await createDialog.getByRole("button", { name: "添加" }).click();
    await created;
    await membersLoaded;
    await expect(page.getByText("方案详情：e2e直播成员方案")).toBeVisible();
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "直播频道" }).click();

    // 合并抽屉：先选类型，再从对应资源库多选添加三类成员
    await page.getByTestId("add-live-member").click();
    const drawer = page.getByTestId("live-add-drawer");
    await drawer.getByTestId(`live-option-group-${group.id}`).check();
    await drawer.getByRole("tab", { name: "外部直播源" }).click();
    await drawer.getByTestId(`live-option-external-${external.id}`).check();
    await drawer.getByRole("tab", { name: "直播方案" }).click();
    await drawer.getByTestId(`live-option-subscription-${sub.id}`).check();
    await drawer.getByTestId("live-add-confirm").click();
    await expect(drawer).toBeHidden();

    const list = page.getByTestId("live-members-list");
    await expect(list.getByText("频道组", { exact: true })).toBeVisible();
    await expect(list.getByText("外部订阅", { exact: true })).toBeVisible();
    await expect(list.getByText("内部订阅", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案详情：e2e直播成员方案")).toBeVisible();
    expect(await (await page.request.get("/api/config/p/e2e-live-members.txt")).text()).toContain(
      "e2e方案成员频道",
    );

    // 再进编辑态：把第 3 项（订阅）拖到第 1 项
    await page.getByTestId("edit-profile").click();
    await page.getByRole("tab", { name: "直播频道" }).click();
    const currentList = page.getByTestId("live-members-list");
    const dragHandle = currentList.getByLabel("拖拽排序").nth(2);
    const targetRow = currentList.getByTestId(`live-row-group-${group.id}`);
    await dragHandle.scrollIntoViewIfNeeded();
    const from = await dragHandle.boundingBox();
    const to = await targetRow.boundingBox();
    await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
    await page.mouse.down();
    await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.getByRole("button", { name: "保存方案" }).click();
    await expect(page.getByText("方案详情：e2e直播成员方案")).toBeVisible();

    const cfg = (await (await page.request.get("/api/config/p/e2e-live-members.json")).json()) as {
      lives: Array<{ name?: string; group?: string; url?: string }>;
    };
    expect(cfg.lives).toHaveLength(3);
    expect(cfg.lives[0]!.url).toContain("/api/live/s/e2e-profile-member-sub.txt");
    expect(cfg.lives[1]!.group).toBe("e2e方案成员组");
    expect(cfg.lives[2]!.url).toBe("http://localhost:3198/e2e-ext.txt");
    // 外链订阅与外部直播源都不进 live.txt
    expect(await (await page.request.get("/api/config/p/e2e-live-members.txt")).text()).toContain(
      "e2e方案成员频道",
    );
  } finally {
    // 清理临时方案与候选，避免污染后续旅程（共享同一个测试库）。
    // 单项失败不能阻断其余清理，否则残留实体会级联污染后续用例。
    for (const url of [
      "/api/profiles/e2e-live-members",
      `/api/live-subscriptions/${sub.id}`,
      `/api/external-live-sources/${external.id}`,
      `/api/lives/${group.id}`,
    ]) {
      await page.request.delete(url).catch((err) => {
        console.warn(`E2E 清理失败：${url}`, err);
      });
    }
  }
});
