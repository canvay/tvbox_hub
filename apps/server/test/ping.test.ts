import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/index.js";
import type { PingResponse } from "@tvbox-hub/shared";

describe("测试 seam：Hono app 内存请求", () => {
  it("GET /api/ping 返回 ok 与服务端时间", async () => {
    const app = createApp();
    const res = await app.request("/api/ping");
    expect(res.status).toBe(200);

    const body = (await res.json()) as PingResponse;
    expect(body.status).toBe("ok");
    expect(() => new Date(body.serverTime).toISOString()).not.toThrow();
  });

  it("未知路径返回 404", async () => {
    const app = createApp();
    const res = await app.request("/api/nothing");
    expect(res.status).toBe(404);
  });
});

describe("测试 seam：内存 SQLite 独立初始化", () => {
  it("每个 :memory: 调用得到互相隔离的独立数据库", () => {
    const a = createDb(":memory:");
    const b = createDb(":memory:");

    // 在 a 里建一张表，b 里应看不到
    a.sqlite.exec("CREATE TABLE marker (id INTEGER)");
    const tablesInB = b.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='marker'")
      .all();
    expect(tablesInB).toHaveLength(0);
  });

  it("外键约束已开启", () => {
    const { sqlite } = createDb(":memory:");
    const row = sqlite.prepare("PRAGMA foreign_keys").get() as {
      foreign_keys: number;
    };
    expect(row.foreign_keys).toBe(1);
  });
});
