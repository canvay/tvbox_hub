import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createApp } from "../src/app.js";
import { createDb, migrateDb, defaultMigrationsFolder } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";

const authConfig = { username: "admin", password: "secret123", secret: "test-secret", ttlHours: 1 };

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

describe("默认直播订阅迁移与保护", () => {
  it("新库有唯一的 default 订阅，且默认方案只引用它", () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const subs = appDb.sqlite
      .prepare("SELECT id, slug, name FROM live_subscriptions")
      .all() as Array<{
      id: number;
      slug: string;
      name: string;
    }>;
    expect(subs).toHaveLength(1);
    expect(subs[0]!.slug).toBe("default");
    const members = appDb.sqlite
      .prepare(
        "SELECT ref_id, form FROM profile_live_members WHERE profile_id = 1 AND kind = 'subscription'",
      )
      .all() as Array<{ ref_id: number; form: string }>;
    expect(members).toHaveLength(1);
    expect(members[0]!.ref_id).toBe(subs[0]!.id);
    expect(members[0]!.form).toBe("external");
  });

  it("存量订阅的频道组被复制进 default，旧订阅保留", () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const s = appDb.sqlite;
    // 0034 回放需要旧成员表，该表已在 0037 收口时删除，这里临时重建
    s.exec(
      "CREATE TABLE `profile_live_subscriptions` (`profile_id` integer NOT NULL, `subscription_id` integer NOT NULL, `form` text DEFAULT 'external' NOT NULL, `sort_order` integer DEFAULT 0 NOT NULL, PRIMARY KEY (`profile_id`, `subscription_id`));",
    );
    s.exec(
      "DELETE FROM live_subscription_groups; DELETE FROM profile_live_subscriptions; DELETE FROM live_subscriptions;",
    );
    s.exec(
      "INSERT INTO live_groups (id, name, created_at, updated_at) VALUES (1, 'G1', 0, 0), (2, 'G2', 0, 0);",
    );
    s.exec(
      "INSERT INTO live_subscriptions (id, name, slug, created_at, updated_at) VALUES (10, '旧自动', 'default-live', 0, 0);",
    );
    s.exec(
      "INSERT INTO live_subscription_groups (subscription_id, group_id, sort_order) VALUES (10, 1, 0), (10, 2, 1);",
    );
    s.exec(
      "INSERT INTO profile_live_subscriptions (profile_id, subscription_id, form, sort_order) VALUES (1, 10, 'external', 0);",
    );

    const sql = readFileSync(
      `${defaultMigrationsFolder}/0034_default-live-subscription.sql`,
      "utf8",
    )
      .split("--> statement-breakpoint")
      .join(";");
    s.exec(sql);

    const groups = s
      .prepare(
        "SELECT group_id, sort_order FROM live_subscription_groups WHERE subscription_id = (SELECT id FROM live_subscriptions WHERE slug='default') ORDER BY sort_order",
      )
      .all();
    expect(groups).toEqual([
      { group_id: 1, sort_order: 0 },
      { group_id: 2, sort_order: 1 },
    ]);
    const old = s.prepare("SELECT id FROM live_subscriptions WHERE slug='default-live'").all();
    expect(old).toHaveLength(1);
  });

  it("默认订阅不可删除、可改名、slug 不可改", async () => {
    const { req } = await makeApp();
    const list = (await (await req("/api/live-subscriptions")).json()) as {
      items: Array<{ id: number; slug: string }>;
    };
    const def = list.items.find((s) => s.slug === "default")!;
    expect((await req(`/api/live-subscriptions/${def.id}`, { method: "DELETE" })).status).toBe(400);
    expect(
      (
        await req(`/api/live-subscriptions/${def.id}`, {
          method: "PUT",
          body: JSON.stringify({ name: "我的默认直播" }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await req(`/api/live-subscriptions/${def.id}`, {
          method: "PUT",
          body: JSON.stringify({ slug: "other" }),
        })
      ).status,
    ).toBe(400);
  });

  it("频道归属可整体替换为多个组，线路仍需至少一条", async () => {
    const { req } = await makeApp();
    const g1 = (await (
      await req("/api/lives", { method: "POST", body: JSON.stringify({ name: "G1" }) })
    ).json()) as { id: number };
    const g2 = (await (
      await req("/api/lives", { method: "POST", body: JSON.stringify({ name: "G2" }) })
    ).json()) as { id: number };
    const ch = (await (
      await req(`/api/lives/${g1.id}/channels`, {
        method: "POST",
        body: JSON.stringify({
          name: "CCTV1",
          urls: [{ url: "http://a.example.com/1.m3u8", name: "高清" }],
        }),
      })
    ).json()) as { id: number };

    // 归属整体替换为两个组
    expect(
      (
        await req(`/api/lives/channels/${ch.id}/groups`, {
          method: "PUT",
          body: JSON.stringify({ groupIds: [g1.id, g2.id] }),
        })
      ).status,
    ).toBe(200);
    // 非法 groupId 拒绝
    expect(
      (
        await req(`/api/lives/channels/${ch.id}/groups`, {
          method: "PUT",
          body: JSON.stringify({ groupIds: [99999] }),
        })
      ).status,
    ).toBe(400);
    // 线路仍需至少一条
    expect(
      (
        await req(`/api/lives/channels/${ch.id}`, {
          method: "PUT",
          body: JSON.stringify({ urls: [] }),
        })
      ).status,
    ).toBe(400);

    const groups = (await (await req("/api/lives")).json()) as {
      items: Array<{ id: number; channels: Array<{ id: number }> }>;
    };
    expect(groups.items.find((g) => g.id === g2.id)!.channels.map((c) => c.id)).toContain(ch.id);
    expect(groups.items.find((g) => g.id === g1.id)!.channels.map((c) => c.id)).toContain(ch.id);

    // 零组频道：清空归属后频道仍存在，但不在任何组
    expect(
      (
        await req(`/api/lives/channels/${ch.id}/groups`, {
          method: "PUT",
          body: JSON.stringify({ groupIds: [] }),
        })
      ).status,
    ).toBe(200);
    const groups2 = (await (await req("/api/lives")).json()) as {
      items: Array<{ channels: Array<{ id: number }> }>;
    };
    expect(groups2.items.flatMap((g) => g.channels.map((c) => c.id))).not.toContain(ch.id);
  });
});
