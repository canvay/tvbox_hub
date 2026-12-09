import { test, expect } from "@playwright/test";

// 接口文档页（票 23）：服务端渲染 /docs，前端资源随仓库自带，不依赖外网 CDN。
// 该页公开可看，试请求依赖同源 admin 登录 cookie。
test("接口文档页可打开并渲染 Scalar", async ({ page, request }) => {
  await page.goto("/docs");

  // 页面标题来自 server 传入的 pageTitle
  await expect(page).toHaveTitle("TVBox Hub API");
  // Scalar 渲染完成后信息区显示 spec 的 info.title（UMD 单文件本地加载，无需外网）
  await expect(page.getByText("TVBox Hub API").first()).toBeVisible({ timeout: 20_000 });

  // 同一个挂载点同时提供 spec
  const res = await request.get("/docs/openapi.json");
  expect(res.ok()).toBeTruthy();
  const spec = (await res.json()) as {
    openapi: string;
    paths: Record<string, unknown>;
  };
  expect(spec.openapi).toBe("3.1.0");
  expect(spec.paths["/api/ping"]).toBeTruthy();
  expect(spec.paths["/api/sites"]).toBeTruthy();
});
