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

async function addGroup(req: (p: string, i?: RequestInit) => Promise<Response>, name: string) {
  return (await (await req("/api/lives", { method: "POST", body: JSON.stringify({ name }) })).json()) as { id: number };
}

async function addChannel(req: (p: string, i?: RequestInit) => Promise<Response>, groupId: number, name: string) {
  return (await (await req(`/api/lives/${groupId}/channels`, {
    method: "POST",
    body: JSON.stringify({ name, urls: [{ url: `http://a.example.com/${name}.m3u8` }] }),
  })).json()) as { id: number };
}

describe("频道多组归属", () => {
  it("频道可归属多个组；删组只删关联、不删频道", async () => {
    const { req } = await makeApp();
    const g1 = await addGroup(req, "G1");
    const g2 = await addGroup(req, "G2");
    const ch = await addChannel(req, g1.id, "多组频道");

    // 替换归属为两个组，读取校验
    const put = await req(`/api/lives/channels/${ch.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [g1.id, g2.id] }),
    });
    expect(put.status).toBe(200);
    expect(await (await req(`/api/lives/channels/${ch.id}/groups`)).json()).toEqual({ groupIds: [g1.id, g2.id] });

    // 删除 g1：频道应仍在 g2，且频道本身未被删
    expect((await req(`/api/lives/${g1.id}`, { method: "DELETE" })).status).toBe(200);
    const groups = await (await req("/api/lives")).json() as { items: Array<{ id: number; channels: Array<{ id: number }> }> };
    expect(groups.items.find((g) => g.id === g2.id)!.channels.map((c) => c.id)).toContain(ch.id);
    expect(groups.items.find((g) => g.id === g1.id)).toBeUndefined();
  });

  it("频道名全局唯一：跨组同名被拒绝，改名冲突被拒绝", async () => {
    const { req } = await makeApp();
    const g1 = await addGroup(req, "G1");
    const g2 = await addGroup(req, "G2");
    await addChannel(req, g1.id, "同名频道");
    const dup = await req(`/api/lives/${g2.id}/channels`, {
      method: "POST",
      body: JSON.stringify({ name: "同名频道", urls: [{ url: "http://b.example.com/x.m3u8" }] }),
    });
    expect(dup.status).toBe(409);

    const g3 = await addGroup(req, "G3");
    const other = await addChannel(req, g3.id, "另一个频道");
    const rename = await req(`/api/lives/channels/${other.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "同名频道" }),
    });
    expect(rename.status).toBe(409);
  });

  it("TXT 导入按频道名合并跨组频道与线路", async () => {
    const { req } = await makeApp();
    const txt = [
      "组A,#genre#",
      "共用频道,http://a.example.com/1.m3u8",
      "组B,#genre#",
      "共用频道,http://b.example.com/2.m3u8",
    ].join("\n");
    const res = await req("/api/lives/import-txt", {
      method: "POST",
      body: JSON.stringify({ text: txt }),
    });
    expect(res.status).toBe(200);
    const stats = await res.json() as { groupsCreated: number; channelsCreated: number; urlsMerged: number };
    expect(stats.groupsCreated).toBe(2);
    expect(stats.channelsCreated).toBe(1);
    expect(stats.urlsMerged).toBe(1);

    const groups = await (await req("/api/lives")).json() as {
      items: Array<{ name: string; channels: Array<{ name: string; urls: Array<{ url: string }> }> }>;
    };
    const chA = groups.items.find((g) => g.name === "组A")!.channels[0]!;
    const chB = groups.items.find((g) => g.name === "组B")!.channels[0]!;
    // 跨组同名频道是同一条频道：id 相同，且各自输出都含合并后的两路地址
    expect(chA.id).toBe(chB.id);
    expect(chA.urls).toHaveLength(2);
    expect(chB.urls).toHaveLength(2);
  });

  it("频道库返回全库频道及所属组，含未归属任何组的频道", async () => {
    const { req } = await makeApp();
    const g1 = await addGroup(req, "G1");
    const g2 = await addGroup(req, "G2");
    const multi = await addChannel(req, g1.id, "多组频道");
    const single = await addChannel(req, g1.id, "单组频道");

    // 多组频道追加 g2：保留原归属 g1
    await req(`/api/lives/channels/${multi.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [g1.id, g2.id] }),
    });
    // 单组频道移出所有组：变成零组频道
    await req(`/api/lives/channels/${single.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [] }),
    });

    const res = await req("/api/lives/channels");
    expect(res.status).toBe(200);
    const lib = (await res.json()) as {
      items: Array<{ id: number; name: string; groupIds: number[]; urls: unknown[] }>;
    };
    expect(lib.items).toHaveLength(2);
    expect(lib.items.find((c) => c.id === multi.id)!.groupIds).toEqual([g1.id, g2.id]);
    expect(lib.items.find((c) => c.id === single.id)!.groupIds).toEqual([]);
    expect(lib.items[0]!.urls.length).toBeGreaterThan(0);
  });

  it("迁移把同名跨组频道合并为一条并保留多组关联", () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const s = appDb.sqlite;
    const sql = readFileSync(`${defaultMigrationsFolder}/0035_channel-multiple-groups.sql`, "utf8")
      .split("--> statement-breakpoint")
      .join(";");

    // 构造 0035 之前的 schem：删除已建对象，回退 live_channels 到带 group_id 的形态
    s.pragma("foreign_keys=OFF");
    s.exec("DROP TABLE IF EXISTS live_channel_groups; DELETE FROM live_channels;");
    s.exec(`
      CREATE TABLE lc_old (
        id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
        group_id integer NOT NULL REFERENCES live_groups(id) ON DELETE cascade,
        name text NOT NULL,
        urls text NOT NULL,
        created_at integer NOT NULL,
        updated_at integer NOT NULL
      );
    `);
    s.exec("INSERT INTO live_groups (id,name,created_at,updated_at) VALUES (1,'G1',0,0),(2,'G2',0,0);");
    s.exec(`INSERT INTO lc_old (id,group_id,name,urls,created_at,updated_at) VALUES
      (1,1,'同名','[{"url":"http://a/1.m3u8"}]',0,0),
      (2,2,'同名','[{"url":"http://b/2.m3u8"}]',0,0);`);
    s.exec("DROP TABLE live_channels; ALTER TABLE lc_old RENAME TO live_channels;");
    s.pragma("foreign_keys=ON");

    s.pragma("foreign_keys=OFF");
    s.exec("BEGIN;");
    s.exec(sql);
    s.exec("COMMIT;");
    s.pragma("foreign_keys=ON");

    expect((s.prepare("SELECT COUNT(*) n FROM live_channels WHERE name='同名'").get() as { n: number }).n).toBe(1);
    expect((s.prepare("SELECT COUNT(*) n FROM live_channel_groups").get() as { n: number }).n).toBe(2);
  });
});
