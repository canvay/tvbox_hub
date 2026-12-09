import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { setDefaultMembers } from "../src/profiles/membership.js";
import type { Parse, TvboxRepoConfig } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

async function makeApp() {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig });
  const login = await app.request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "secret123" }),
    headers: { "Content-Type": "application/json" },
  });
  const cookie = `${SESSION_COOKIE}=${login.headers.get("set-cookie")!.split(";")[0]!.split("=").slice(1).join("=")}`;
  const req = (path: string, init?: RequestInit) =>
    app.request(path, {
      ...init,
      headers: { "Content-Type": "application/json", Cookie: cookie, ...init?.headers },
    });
  return { req, appDb };
}

describe("解析器端点", () => {
  let req: (path: string, init?: RequestInit) => Promise<Response>;
  let appDb: ReturnType<typeof createDb>;

  beforeAll(async () => {
    ({ req, appDb } = await makeApp());
  });

  it("CRUD 全流程（含 type 2 特殊 url 值）", async () => {
    const created = (await (
      await req("/api/parses", {
        method: "POST",
        body: JSON.stringify({ name: "Json并发", type: 2, url: "Serial" }),
      })
    ).json()) as Parse;
    expect(created.name).toBe("Json并发");
    expect(created.type).toBe(2);
    expect(created.url).toBe("Serial");

    const updated = (await (
      await req(`/api/parses/${created.id}`, {
        method: "PUT",
        body: JSON.stringify({ name: "Json轮询", url: "Demo" }),
      })
    ).json()) as Parse;
    expect(updated.name).toBe("Json轮询");
    expect(updated.url).toBe("Demo");

    const del = await req(`/api/parses/${created.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    expect((await req(`/api/parses/${created.id}`, { method: "DELETE" })).status).toBe(404);
  });

  it("校验：空名称/非法 type/空 url/超长 url 返回 400", async () => {
    for (const bad of [
      { name: "", type: 1, url: "https://x.com/parse" },
      { name: "坏type", type: 9, url: "https://x.com/parse" },
      { name: "空url", type: 1, url: "" },
      { name: "超长url", type: 1, url: "https://" + "x".repeat(300) },
    ]) {
      const res = await req("/api/parses", { method: "POST", body: JSON.stringify(bad) });
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("默认方案成员的解析器按 id 升序进入 repo.json 的 parses，非成员排除", async () => {
    const a = (await (
      await req("/api/parses", {
        method: "POST",
        body: JSON.stringify({ name: "解析甲", type: 0, url: "https://a.example.com/parse" }),
      })
    ).json()) as Parse;
    const b = (await (
      await req("/api/parses", {
        method: "POST",
        body: JSON.stringify({ name: "解析乙", type: 1, url: "https://b.example.com/parse" }),
      })
    ).json()) as Parse;
    await req("/api/parses", {
      method: "POST",
      body: JSON.stringify({ name: "入池未入方案", type: 2, url: "Serial" }),
    });

    // 成员关系：甲、乙入默认方案，第三条不入
    await setDefaultMembers(appDb.db, {
      siteIds: [],
      channelIds: [],
      parseIds: [a.id, b.id],
    });

    const cfg = (await (await req("/api/config/repo.json")).json()) as TvboxRepoConfig;
    expect(cfg.parses).toHaveLength(2);
    expect(cfg.parses[0]).toEqual({ name: "解析甲", type: 0, url: "https://a.example.com/parse" });
    expect(cfg.parses[1]).toEqual({ name: "解析乙", type: 1, url: "https://b.example.com/parse" });

    // 移除乙的成员关系 → 排除出配置
    await setDefaultMembers(appDb.db, {
      siteIds: [],
      channelIds: [],
      parseIds: [a.id],
    });
    const cfg2 = (await (await req("/api/config/repo.json")).json()) as TvboxRepoConfig;
    expect(cfg2.parses).toHaveLength(1);
    expect(cfg2.parses[0]!.name).toBe("解析甲");
  });
});
