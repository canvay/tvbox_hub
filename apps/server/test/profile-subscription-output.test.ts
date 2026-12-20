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
  return { req, rawApp };
}

async function seed(req: (p: string, i?: RequestInit) => Promise<Response>) {
  const group = (
    (await (
      await req("/api/lives", {
        method: "POST",
        body: JSON.stringify({ name: "央视频道", password: "1234" }),
      })
    ).json()) as { id: number }
  ).id;
  await req(`/api/lives/${group}/channels`, {
    method: "POST",
    body: JSON.stringify({
      name: "CCTV-1",
      urls: [{ url: "http://a.example.com/cctv1.m3u8", name: "高清" }],
    }),
  });
  const created = await req("/api/live-subscriptions", {
    method: "POST",
    body: JSON.stringify({
      name: "家庭直播",
      slug: "home-live",
      epg: "http://epg.example.com.xml",
      playerType: 1,
    }),
  });
  const sub = (await created.json()) as LiveSubscription;
  await req(`/api/live-subscriptions/${sub.id}/groups`, {
    method: "PUT",
    body: JSON.stringify({ groupIds: [group] }),
  });
  return { group, sub };
}

async function setMembers(
  req: (p: string, i?: RequestInit) => Promise<Response>,
  subscriptionIds: number[],
  forms: Record<number, "builtin" | "external">,
) {
  const res = await req("/api/profiles/default/members", {
    method: "PUT",
    body: JSON.stringify({
      siteIds: [],
      parseIds: [],
      liveMembers: subscriptionIds.map((id) => ({
        kind: "subscription",
        id,
        form: forms[id] ?? "external",
      })),
    }),
  });
  expect(res.status).toBe(200);
}

describe("方案引用直播订阅的输出", () => {
  it("外链形式：lives 指向订阅地址并带 epg/playerType", async () => {
    const { req, rawApp } = await makeApp();
    const { sub } = await seed(req);
    await setMembers(req, [sub.id], { [sub.id]: "external" });

    const cfg = (await (await rawApp("/api/config/repo.json")).json()) as {
      lives: Array<{ name: string; type: number; url: string; epg?: string; playerType?: number }>;
    };
    expect(cfg.lives).toHaveLength(1);
    expect(cfg.lives[0]).toMatchObject({
      name: "家庭直播",
      type: 0,
      epg: "http://epg.example.com.xml",
      playerType: 1,
    });
    expect(cfg.lives[0]!.url).toContain("/api/live/s/home-live.txt");
  });

  it("内置形式：lives 展开为组/频道，组名含密码、线路名拼 $", async () => {
    const { req, rawApp } = await makeApp();
    const { sub } = await seed(req);
    await setMembers(req, [sub.id], { [sub.id]: "builtin" });

    const cfg = (await (await rawApp("/api/config/repo.json")).json()) as {
      lives: Array<{ group?: string; channels?: Array<{ name: string; urls: string[] }> }>;
    };
    expect(cfg.lives).toHaveLength(1);
    expect(cfg.lives[0]).toEqual({
      group: "央视频道_1234",
      channels: [{ name: "CCTV-1", urls: ["http://a.example.com/cctv1.m3u8$高清"] }],
    });
  });

  it("默认 live.txt 仍输出订阅组的频道内容", async () => {
    const { req, rawApp } = await makeApp();
    const { sub } = await seed(req);
    await setMembers(req, [sub.id], { [sub.id]: "builtin" });
    const txt = await (await rawApp("/api/config/live.txt")).text();
    expect(txt).toContain("央视频道_1234,#genre#");
    expect(txt).toContain("CCTV-1,http://a.example.com/cctv1.m3u8$高清");
  });

  it("成员端点支持按 id 与 slug 读写订阅成员", async () => {
    const { req } = await makeApp();
    const { sub } = await seed(req);
    await setMembers(req, [sub.id], { [sub.id]: "external" });
    const members = (await (await req("/api/profiles/default/members")).json()) as {
      liveMembers: Array<{ kind: string; id: number; form?: string }>;
    };
    expect(members.liveMembers).toEqual([{ kind: "subscription", id: sub.id, form: "external" }]);
  });
});
