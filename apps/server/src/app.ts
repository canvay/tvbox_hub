import { Hono } from "hono";
import type { PingResponse } from "@tvbox-hub/shared";

/**
 * 组装 Hono 应用。与启动入口分离，测试可以直接对返回的 app 实例
 * 用 app.request() 发内存请求（本项目的唯一测试 seam）。
 */
export function createApp() {
  const app = new Hono();

  // 健康检查端点：管理后台用它判断服务端是否可达
  app.get("/api/ping", (c) => {
    const body: PingResponse = {
      status: "ok",
      serverTime: new Date().toISOString(),
    };
    return c.json(body);
  });

  return app;
}
