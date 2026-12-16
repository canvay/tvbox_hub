import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

/** 站点页客户端分页：超过一页时显示分页条，翻页后行内容变化（票 29） */
test("站点分页：超过一页时分页条可用", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  const created: number[] = [];
  try {
    // 21 条保证至少两页（默认每页 20 条）
    for (let i = 1; i <= 21; i++) {
      const res = await page.request.post("/api/sites", {
        data: {
          name: `e2e分页站${i}`,
          type: 1,
          url: `http://localhost:3198/pagination-${i}.php/provide/vod`,
        },
      });
      expect(res.ok()).toBeTruthy();
      created.push(((await res.json()) as { id: number }).id);
    }

    await page.getByRole("link", { name: "站点接口", exact: true }).click();
    await expect(page.getByText(/第 1\/\d+ 页/)).toBeVisible();
    await expect(page.getByRole("button", { name: "上一页" })).toBeDisabled();
    expect(await page.locator("tbody tr").count()).toBeLessThanOrEqual(20);

    await page.getByRole("button", { name: "下一页" }).click();
    await expect(page.getByText(/第 2\/\d+ 页/)).toBeVisible();
  } finally {
    for (const id of created) {
      await page.request.delete(`/api/sites/${id}`);
    }
  }
});
