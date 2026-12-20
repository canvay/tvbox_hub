import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import type { LiveSubscription } from "@tvbox-hub/shared";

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
  const rawApp = (path: string, init?: RequestInit) => app.request(path, init);
  return { req, rawApp, appDb };
}

async function addGroup(req: (p: string, i?: RequestInit) => Promise<Response>, name: string) {
  const res = await req("/api/lives", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: number };
}

async function addChannel(
  req: (p: string, i?: RequestInit) => Promise<Response>,
  groupId: number,
  name: string,
) {
  const res = await req(`/api/lives/${groupId}/channels`, {
    method: "POST",
    body: JSON.stringify({
      name,
      urls: [{ url: `http://a.example.com/${name}.m3u8`, name: "高清" }],
    }),
  });
  expect(res.status).toBe(201);
}

describe("直播订阅管理端点鉴权", () => {
  it("管理端点未登录一律 401", async () => {
    const { rawApp } = await makeApp();
    expect((await rawApp("/api/live-subscriptions")).status).toBe(401);
    expect(
      (
        await rawApp("/api/live-subscriptions", {
          method: "POST",
          body: JSON.stringify({ name: "x", slug: "x" }),
        })
      ).status,
    ).toBe(401);
    expect((await rawApp("/api/live-subscriptions/1/groups")).status).toBe(401);
  });

  it("订阅 TXT 地址公开可访问", async () => {
    const { rawApp } = await makeApp();
    expect((await rawApp("/api/live/s/nope.txt")).status).toBe(404);
  });
});

describe("直播订阅 CRUD 与成员", () => {
  it("slug 校验、唯一、创建后不可改", async () => {
    const { req } = await makeApp();
    expect(
      (
        await req("/api/live-subscriptions", {
          method: "POST",
          body: JSON.stringify({ name: "x", slug: "BAD_SLUG" }),
        })
      ).status,
    ).toBe(400);
    const created = await req("/api/live-subscriptions", {
      method: "POST",
      body: JSON.stringify({ name: "家庭直播", slug: "home-live" }),
    });
    expect(created.status).toBe(201);
    const dupe = await req("/api/live-subscriptions", {
      method: "POST",
      body: JSON.stringify({ name: "另一个", slug: "home-live" }),
    });
    expect(dupe.status).toBe(409);
    const sub = (await created.json()) as LiveSubscription;
    const rename = await req(`/api/live-subscriptions/${sub.id}`, {
      method: "PUT",
      body: JSON.stringify({ slug: "other" }),
    });
    expect(rename.status).toBe(400);
  });

  it("成员按传入顺序保存，删除订阅不影响频道组", async () => {
    const { req } = await makeApp();
    const g1 = await addGroup(req, "组一");
    const g2 = await addGroup(req, "组二");
    const created = await req("/api/live-subscriptions", {
      method: "POST",
      body: JSON.stringify({ name: "订阅", slug: "sub" }),
    });
    const sub = (await created.json()) as LiveSubscription;

    const put = await req(`/api/live-subscriptions/${sub.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [g2.id, g1.id] }),
    });
    expect(put.status).toBe(200);
    const members = (await put.json()) as { groupIds: number[] };
    expect(members.groupIds).toEqual([g2.id, g1.id]);

    const bad = await req(`/api/live-subscriptions/${sub.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [99999] }),
    });
    expect(bad.status).toBe(400);

    const del = await req(`/api/live-subscriptions/${sub.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    const lives = (await (await req("/api/lives")).json()) as { items: unknown[] };
    expect(lives.items).toHaveLength(2);
  });
});

describe("直播订阅 TXT 地址输出", () => {
  it("按订阅内组顺序输出，保留组密码与线路名", async () => {
    const { req, rawApp } = await makeApp();
    const g1Res = await req("/api/lives", {
      method: "POST",
      body: JSON.stringify({ name: "组一", password: "1111" }),
    });
    const g1 = (await g1Res.json()) as { id: number };
    const g2 = await addGroup(req, "组二");
    await addChannel(req, g1.id, "频道甲");
    await addChannel(req, g2.id, "频道乙");

    const created = await req("/api/live-subscriptions", {
      method: "POST",
      body: JSON.stringify({
        name: "订阅",
        slug: "txt-sub",
        epg: "http://epg.example.com.xml",
        playerType: 1,
      }),
    });
    const sub = (await created.json()) as LiveSubscription;
    await req(`/api/live-subscriptions/${sub.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [g2.id, g1.id] }),
    });

    const res = await rawApp("/api/live/s/txt-sub.txt");
    expect(res.status).toBe(200);
    const txt = await res.text();
    expect(txt.indexOf("组二,#genre#")).toBeLessThan(txt.indexOf("组一_1111,#genre#"));
    expect(txt).toContain("频道乙,http://a.example.com/频道乙.m3u8$高清");
    expect(txt).toContain("频道甲,http://a.example.com/频道甲.m3u8$高清");
  });
});
