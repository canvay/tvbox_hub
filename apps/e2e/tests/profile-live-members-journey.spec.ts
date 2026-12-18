import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

// 这是最重的一条旅程，全量跑时容易被 30s 默认超时截断在清理阶段，
// 残留方案会级联污染后续 profile 用例（issue #109）
test.setTimeout(60_000);

// 方案直播成员旅程：编辑器里添加频道组 / 外部直播源 / 直播方案，切换订阅输出形式、拖拽排序，校验输出
test("方案编辑直播：三类成员、内置外链切换、排序与输出一致", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByTestId("account-menu-trigger")).toBeVisible();

  // 准备三类候选：频道组（含频道）、外部直播源、直播订阅（含该频道组）
  const group = (await (
    await page.request.post("/api/lives", { data: { name: "e2e方案成员组" } })
  ).json()) as { id: number };
  await page.request.post(`/api/lives/${group.id}/channels`, {
    data: {
      name: "e2e方案成员频道",
      urls: [{ url: "http://localhost:3198/member.m3u8" }],
    },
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
  await page.getByRole("link", { name: "接口方案", exact: true }).click();
  await page.getByRole("button", { name: "新建方案" }).click();
  const createDialog = page.getByRole("dialog");
  await createDialog.getByLabel("方案名称").fill("e2e直播成员方案");
  await createDialog.getByLabel(/slug/).fill("e2e-live-members");
  const created = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/profiles"),
  );
  await createDialog.getByRole("button", { name: "创建" }).click();
  await created;
  // 新建后 [selectedId] 的异步成员回填会 setMode("view")，等它完成再进编辑态，
  // 否则刚点开的编辑器会被回填关掉（issue #109）
  const membersLoaded = page.waitForResponse(
    (r) => r.request().method() === "GET" && /\/api\/profiles\/\d+\/members/.test(r.url()),
  );
  await membersLoaded;
  await page.getByTestId("edit-profile").click();

  // 依次添加三类成员
  await page.getByTestId("add-live-group").click();
  await page.getByTestId(`add-option-${group.id}`).check();
  await page.getByTestId("add-options-confirm").click();
  await page.getByTestId("add-external-live-source").click();
  await page.getByTestId(`add-option-${external.id}`).check();
  await page.getByTestId("add-options-confirm").click();
  await page.getByTestId("add-subscription").click();
  await page.getByTestId(`add-option-${sub.id}`).check();
  await page.getByTestId("add-options-confirm").click();

  const list = page.getByTestId("live-members-list");
  await expect(list.getByText("频道组", { exact: true })).toBeVisible();
  await expect(list.getByText("外部直播源", { exact: true })).toBeVisible();
  await expect(list.getByText("直播方案", { exact: true })).toBeVisible();

  // 订阅切到内置 → 保存后频道进入 live.txt
  await page.getByTestId(`live-member-form-subscription-${sub.id}`).click();
  await page.getByRole("option", { name: "内置" }).click();
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案详情：e2e直播成员方案")).toBeVisible();
  expect(await (await page.request.get("/api/config/p/e2e-live-members.txt")).text()).toContain(
    "e2e方案成员频道",
  );

  // 再进编辑态：订阅切回外链，并把第 3 项（订阅）拖到第 1 项
  await page.getByTestId("edit-profile").click();
  const currentList = page.getByTestId("live-members-list");
  await page.getByTestId(`live-member-form-subscription-${sub.id}`).click();
  await page.getByRole("option", { name: "外链" }).click();
  await currentList.getByLabel("拖拽排序").nth(2).dragTo(currentList.getByLabel("拖拽排序").nth(0));
  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案详情：e2e直播成员方案")).toBeVisible();

  const cfg = (await (
    await page.request.get("/api/config/p/e2e-live-members.json")
  ).json()) as {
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
