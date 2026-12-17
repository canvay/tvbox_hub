import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import {
  externalLiveSources,
  liveChannelGroups,
  liveChannels,
  liveGroups,
  liveSubscriptionGroups,
  liveSubscriptions,
} from "../src/db/schema.js";
import type { LiveSubscription, TvboxRepoConfig } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

type Req = (path: string, init?: RequestInit) => Promise<Response>;

async function makeApp() {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({
    db: appDb,
    auth: authConfig,
    fetchFn: async () => new Response("", { status: 200 }),
  });
  const login = await app.request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "secret123" }),
    headers: { "Content-Type": "application/json" },
  });
  const cookie = `${SESSION_COOKIE}=${login.headers.get("set-cookie")!.split(";")[0]!.split("=").slice(1).join("=")}`;
  const req: Req = (path, init) =>
    app.request(path, {
      ...init,
      headers: { "Content-Type": "application/json", Cookie: cookie, ...init?.headers },
    });
  const rawApp = (path: string, init?: RequestInit) => app.request(path, init);
  return { req, rawApp, appDb };
}

async function addGroup(
  appDb: Awaited<ReturnType<typeof makeApp>>["appDb"],
  name: string,
  password?: string,
) {
  const [group] = await appDb.db
    .insert(liveGroups)
    .values({ name, ...(password ? { password } : {}) })
    .returning();
  return group!.id;
}

async function addChannel(
  appDb: Awaited<ReturnType<typeof makeApp>>["appDb"],
  groupId: number,
  name: string,
  url: string,
) {
  const [channel] = await appDb.db
    .insert(liveChannels)
    .values({ name, urls: JSON.stringify([{ url }]) })
    .returning();
  await appDb.db.insert(liveChannelGroups).values({ channelId: channel!.id, groupId });
  return channel!.id;
}

async function addSubscription(req: Req, slug: string, groupIds: number[]) {
  const created = await req("/api/live-subscriptions", {
    method: "POST",
    body: JSON.stringify({ name: `订阅-${slug}`, slug }),
  });
  const sub = (await created.json()) as LiveSubscription;
  await req(`/api/live-subscriptions/${sub.id}/groups`, {
    method: "PUT",
    body: JSON.stringify({ groupIds }),
  });
  return sub.id;
}

function setMembers(req: Req, liveMembers: unknown) {
  return req("/api/profiles/default/members", {
    method: "PUT",
    body: JSON.stringify({ siteIds: [], channelIds: [], parseIds: [], liveMembers }),
  });
}

async function repoConfig(rawApp: (p: string) => Promise<Response>) {
  return (await (await rawApp("/api/config/repo.json")).json()) as TvboxRepoConfig;
}

describe("方案直播成员（频道组 / 外部直播源 / 直播方案）", () => {
  it("三类成员按成员顺序输出 lives；只有频道组与内置订阅进入 live.txt", async () => {
    const { req, rawApp, appDb } = await makeApp();
    const groupA = await addGroup(appDb, "A组");
    await addChannel(appDb, groupA, "A频道", "http://a.example.com/a.m3u8");
    const groupB = await addGroup(appDb, "B组");
    await addChannel(appDb, groupB, "B频道", "http://b.example.com/b.m3u8");
    const [external] = await appDb.db
      .insert(externalLiveSources)
      .values({
        name: "外部源",
        url: "http://ext.example.com/live.txt",
        type: "0",
        epg: "http://epg.example.com.xml",
        playerType: 1,
      })
      .returning();
    const sub = await addSubscription(req, "family-live", [groupB]);

    await setMembers(req, [
      { kind: "external", id: external!.id },
      { kind: "group", id: groupA },
      { kind: "subscription", id: sub, form: "external" },
    ]);

    const cfg = await repoConfig(rawApp);
    expect(cfg.lives).toHaveLength(3);
    expect(cfg.lives[0]).toMatchObject({
      name: "外部源",
      type: 0,
      url: "http://ext.example.com/live.txt",
      epg: "http://epg.example.com.xml",
      playerType: 1,
    });
    expect(cfg.lives[1]).toMatchObject({ group: "A组" });
    expect(cfg.lives[2]).toMatchObject({ name: "订阅-family-live" });

    const txt = await (await rawApp("/api/config/live.txt")).text();
    expect(txt).toContain("A频道");
    expect(txt).not.toContain("B频道");
    expect(txt).not.toContain("外部源");
  });

  it("内置订阅的组与直接频道组成员同名（含密码）时合并频道", async () => {
    const { req, rawApp, appDb } = await makeApp();
    const groupA = await addGroup(appDb, "央视频道", "1234");
    await addChannel(appDb, groupA, "CCTV-1", "http://a.example.com/1.m3u8");
    const groupB = await addGroup(appDb, "央视频道", "1234");
    await addChannel(appDb, groupB, "CCTV-5", "http://a.example.com/5.m3u8");
    const sub = await addSubscription(req, "merge-live", [groupB]);

    await setMembers(req, [
      { kind: "group", id: groupA },
      { kind: "subscription", id: sub, form: "builtin" },
    ]);

    const cfg = await repoConfig(rawApp);
    expect(cfg.lives).toHaveLength(1);
    expect(cfg.lives[0]).toEqual({
      group: "央视频道_1234",
      channels: [
        { name: "CCTV-1", urls: ["http://a.example.com/1.m3u8"] },
        { name: "CCTV-5", urls: ["http://a.example.com/5.m3u8"] },
      ],
    });
    const txt = await (await rawApp("/api/config/live.txt")).text();
    expect(txt).toContain("CCTV-1");
    expect(txt).toContain("CCTV-5");
  });

  it("空组、空订阅跳过；被引实体删除后成员被级联清理且输出不报错", async () => {
    const { req, rawApp, appDb } = await makeApp();
    const emptyGroup = await addGroup(appDb, "空组");
    const [external] = await appDb.db
      .insert(externalLiveSources)
      .values({ name: "临时外部源", url: "http://ext.example.com/temp.txt" })
      .returning();
    const emptySub = await addSubscription(req, "empty-live", []);

    await setMembers(req, [
      { kind: "group", id: emptyGroup },
      { kind: "subscription", id: emptySub, form: "builtin" },
      { kind: "external", id: external!.id },
    ]);
    expect((await repoConfig(rawApp)).lives).toHaveLength(1);

    appDb.sqlite.prepare("DELETE FROM `external_live_sources` WHERE `id` = ?").run(external!.id);
    const remaining = appDb.sqlite
      .prepare("SELECT count(*) AS n FROM `profile_live_members`")
      .get() as { n: number };
    expect(remaining.n).toBe(2);
    expect((await repoConfig(rawApp)).lives).toHaveLength(0);
    const txt = await (await rawApp("/api/config/live.txt")).text();
    expect(txt).toBe("");
  });

  it("成员读写往返：liveMembers 原样保留，过渡字段按订阅成员派生", async () => {
    const { req, appDb } = await makeApp();
    const group = await addGroup(appDb, "往返组");
    const [external] = await appDb.db
      .insert(externalLiveSources)
      .values({ name: "往返外部源", url: "http://ext.example.com/round.txt" })
      .returning();
    const sub = await addSubscription(req, "round-live", [group]);
    const members = [
      { kind: "group" as const, id: group },
      { kind: "external" as const, id: external!.id },
      { kind: "subscription" as const, id: sub, form: "builtin" as const },
    ];
    expect((await setMembers(req, members)).status).toBe(200);

    const body = (await (await req("/api/profiles/default/members")).json()) as {
      liveMembers: Array<{ kind: string; id: number; form?: string }>;
    };
    expect(body.liveMembers).toEqual(members);
  });

  it("非法成员在边界被拒绝：kind 非法、重复成员、引用不存在的实体", async () => {
    const { req, appDb } = await makeApp();
    const group = await addGroup(appDb, "合法组");
    expect((await setMembers(req, [{ kind: "unknown", id: group }])).status).toBe(400);
    expect(
      (await setMembers(req, [
        { kind: "group", id: group },
        { kind: "group", id: group },
      ])).status,
    ).toBe(400);
    expect((await setMembers(req, [{ kind: "external", id: 999999 }])).status).toBe(400);
    expect((await setMembers(req, [{ kind: "group", id: group, form: "wrong" }])).status).toBe(400);
  });

  it("存量订阅成员迁移：form 与 sort_order 一并迁入统一表", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const { sqlite } = appDb;
    // 重建 0036 执行前状态：删掉新表与触发器，清空默认方案数据后放入一个带形式的订阅成员
    sqlite.exec(`
      DROP TRIGGER IF EXISTS \`profile_live_members_group_cleanup\`;
      DROP TRIGGER IF EXISTS \`profile_live_members_external_cleanup\`;
      DROP TRIGGER IF EXISTS \`profile_live_members_subscription_cleanup\`;
      DROP TABLE IF EXISTS \`profile_live_members\`;
      CREATE TABLE \`profile_live_subscriptions\` (\`profile_id\` integer NOT NULL, \`subscription_id\` integer NOT NULL, \`form\` text DEFAULT 'external' NOT NULL, \`sort_order\` integer DEFAULT 0 NOT NULL, PRIMARY KEY (\`profile_id\`, \`subscription_id\`));
      DELETE FROM \`profile_live_subscriptions\`;
      INSERT INTO \`live_subscriptions\` (\`name\`, \`slug\`, \`created_at\`, \`updated_at\`)
        VALUES ('旧订阅', 'legacy-live', ${Date.now()}, ${Date.now()});
      INSERT INTO \`profile_live_subscriptions\`
        (\`profile_id\`, \`subscription_id\`, \`form\`, \`sort_order\`)
      VALUES ((SELECT \`id\` FROM \`profiles\` WHERE \`slug\`='default'),
              (SELECT \`id\` FROM \`live_subscriptions\` WHERE \`slug\`='legacy-live'), 'builtin', 3);
    `);
    const sqlPath = fileURLToPath(
      new URL("../drizzle/0036_profile-live-members.sql", import.meta.url),
    );
    for (const statement of readFileSync(sqlPath, "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean)) {
      sqlite.exec(statement);
    }

    const row = sqlite
      .prepare(
        "SELECT `kind`, `ref_id`, `form`, `sort_order` FROM `profile_live_members`",
      )
      .get() as { kind: string; ref_id: number; form: string; sort_order: number };
    expect(row).toEqual({
      kind: "subscription",
      ref_id: expect.any(Number),
      form: "builtin",
      sort_order: 3,
    });
  });
});
