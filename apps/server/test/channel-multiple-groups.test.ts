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
  return (await (
    await req("/api/lives", { method: "POST", body: JSON.stringify({ name }) })
  ).json()) as { id: number };
}

async function addChannel(
  req: (p: string, i?: RequestInit) => Promise<Response>,
  groupId: number,
  name: string,
) {
  return (await (
    await req(`/api/lives/${groupId}/channels`, {
      method: "POST",
      body: JSON.stringify({ name, urls: [{ url: `http://a.example.com/${name}.m3u8` }] }),
    })
  ).json()) as { id: number };
}

describe("未分组建频道", () => {
  it("新端点创建未分组频道：进入频道库、不出现在任何频道组、可再被加入组", async () => {
    const { req } = await makeApp();
    const g1 = await addGroup(req, "G1");

    const created = await req("/api/lives/channels", {
      method: "POST",
      body: JSON.stringify({ name: "未分组频道", urls: [{ url: "http://a.example.com/u.m3u8" }] }),
    });
    expect(created.status).toBe(201);
    const ch = (await created.json()) as { id: number; name: string; urls: unknown[] };
    expect(ch.name).toBe("未分组频道");
    expect(ch.urls).toHaveLength(1);

    // 频道库中可见且 groupIds 为空
    const lib = (await (await req("/api/lives/channels")).json()) as {
      items: Array<{ id: number; groupIds: number[] }>;
    };
    expect(lib.items.find((c) => c.id === ch.id)!.groupIds).toEqual([]);
    // 频道组列表里没有任何组包含它
    const groups = (await (await req("/api/lives")).json()) as {
      items: Array<{ channels: Array<{ id: number }> }>;
    };
    expect(groups.items.every((g) => !g.channels.some((c) => c.id === ch.id))).toBe(true);

    // 之后可从频道组详情页加入某组
    const put = await req(`/api/lives/channels/${ch.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [g1.id] }),
    });
    expect(put.status).toBe(200);
    const groups2 = (await (await req("/api/lives")).json()) as {
      items: Array<{ id: number; channels: Array<{ id: number }> }>;
    };
    expect(groups2.items.find((g) => g.id === g1.id)!.channels.map((c) => c.id)).toContain(ch.id);
  });

  it("新端点校验：重名返回 409、无合法线路返回 400", async () => {
    const { req } = await makeApp();
    const first = await req("/api/lives/channels", {
      method: "POST",
      body: JSON.stringify({ name: "唯一频道", urls: [{ url: "http://a.example.com/1.m3u8" }] }),
    });
    expect(first.status).toBe(201);

    const dup = await req("/api/lives/channels", {
      method: "POST",
      body: JSON.stringify({ name: "唯一频道", urls: [{ url: "http://a.example.com/2.m3u8" }] }),
    });
    expect(dup.status).toBe(409);

    const noUrl = await req("/api/lives/channels", {
      method: "POST",
      body: JSON.stringify({ name: "无线路频道", urls: [] }),
    });
    expect(noUrl.status).toBe(400);
  });
});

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
    expect(await (await req(`/api/lives/channels/${ch.id}/groups`)).json()).toEqual({
      groupIds: [g1.id, g2.id],
    });

    // 删除 g1：频道应仍在 g2，且频道本身未被删
    expect((await req(`/api/lives/${g1.id}`, { method: "DELETE" })).status).toBe(200);
    const groups = (await (await req("/api/lives")).json()) as {
      items: Array<{ id: number; channels: Array<{ id: number }> }>;
    };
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
    const stats = (await res.json()) as {
      groupsCreated: number;
      channelsCreated: number;
      urlsMerged: number;
    };
    expect(stats.groupsCreated).toBe(2);
    expect(stats.channelsCreated).toBe(1);
    expect(stats.urlsMerged).toBe(1);

    const groups = (await (await req("/api/lives")).json()) as {
      items: Array<{
        name: string;
        channels: Array<{ name: string; urls: Array<{ url: string }> }>;
      }>;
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

    // 构造 0035 之前的 schema：删除已建对象，回退 live_channels 到带 group_id 的形态。
    // 0035 还引用了旧方案直播频道成员表（已在 0037 收口删除），回放前临时重建。
    s.pragma("foreign_keys=OFF");
    s.exec("DROP TABLE IF EXISTS live_channel_groups; DELETE FROM live_channels;");
    s.exec(
      "CREATE TABLE IF NOT EXISTS `profile_live_channels` (`profile_id` integer NOT NULL, `channel_id` integer NOT NULL, PRIMARY KEY (`profile_id`, `channel_id`));",
    );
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
    s.exec(
      "INSERT INTO live_groups (id,name,created_at,updated_at) VALUES (1,'G1',0,0),(2,'G2',0,0);",
    );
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

    expect(
      (s.prepare("SELECT COUNT(*) n FROM live_channels WHERE name='同名'").get() as { n: number })
        .n,
    ).toBe(1);
    expect((s.prepare("SELECT COUNT(*) n FROM live_channel_groups").get() as { n: number }).n).toBe(
      2,
    );
  });
});

describe("频道组内顺序", () => {
  it("调整组内顺序后列表、输出与后续追加保持一致", async () => {
    const { req } = await makeApp();
    const g = await addGroup(req, "顺序组");
    const a = await addChannel(req, g.id, "频道A");
    const b = await addChannel(req, g.id, "频道B");
    const c = await addChannel(req, g.id, "频道C");

    const ids = async () => {
      const groups = (await (await req("/api/lives")).json()) as {
        items: Array<{ id: number; channels: Array<{ id: number }> }>;
      };
      return groups.items.find((x) => x.id === g.id)!.channels.map((ch) => ch.id);
    };
    expect(await ids()).toEqual([a.id, b.id, c.id]);

    // 整体重排
    const reorder = await req(`/api/lives/${g.id}/channels/order`, {
      method: "PUT",
      body: JSON.stringify({ channelIds: [c.id, a.id, b.id] }),
    });
    expect(reorder.status).toBe(200);
    expect(await ids()).toEqual([c.id, a.id, b.id]);

    // 与频道名无关的顺序也体现在导出 txt 中
    expect(await (await req("/api/lives/export-txt")).text()).toContain(
      "频道C,http://a.example.com/频道C.m3u8\n频道A,http://a.example.com/频道A.m3u8\n频道B,http://a.example.com/频道B.m3u8",
    );

    // 新加入的频道追加到末尾
    const d = await addChannel(req, g.id, "频道D");
    expect(await ids()).toEqual([c.id, a.id, b.id, d.id]);

    // 校验：遗漏频道、重复、分组不存在
    const missing = await req(`/api/lives/${g.id}/channels/order`, {
      method: "PUT",
      body: JSON.stringify({ channelIds: [c.id, a.id, b.id] }),
    });
    expect(missing.status).toBe(400);
    const dup = await req(`/api/lives/${g.id}/channels/order`, {
      method: "PUT",
      body: JSON.stringify({ channelIds: [c.id, c.id, a.id, b.id] }),
    });
    expect(dup.status).toBe(400);
    const notFound = await req("/api/lives/9999/channels/order", {
      method: "PUT",
      body: JSON.stringify({ channelIds: [a.id] }),
    });
    expect(notFound.status).toBe(404);
  });

  it("频道加入新组时追加到末尾，重新保存原有归属保留原顺序", async () => {
    const { req } = await makeApp();
    const g1 = await addGroup(req, "G1");
    const g2 = await addGroup(req, "G2");
    const a = await addChannel(req, g1.id, "A");
    const b = await addChannel(req, g1.id, "B");
    const c = await addChannel(req, g2.id, "C");

    // 把 a 加入 g2（同时保留 g1）：g2 中追加在 c 后
    await req(`/api/lives/channels/${a.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [g1.id, g2.id] }),
    });
    let groups = (await (await req("/api/lives")).json()) as {
      items: Array<{ id: number; channels: Array<{ id: number }> }>;
    };
    expect(groups.items.find((x) => x.id === g2.id)!.channels.map((ch) => ch.id)).toEqual([
      c.id,
      a.id,
    ]);

    // g1 重排为 b,a；再把 a 的归属整体保存为 [g1,g2]，g1 内顺序应保持 b,a
    await req(`/api/lives/${g1.id}/channels/order`, {
      method: "PUT",
      body: JSON.stringify({ channelIds: [b.id, a.id] }),
    });
    await req(`/api/lives/channels/${a.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [g1.id, g2.id] }),
    });
    groups = (await (await req("/api/lives")).json()) as {
      items: Array<{ id: number; channels: Array<{ id: number }> }>;
    };
    expect(groups.items.find((x) => x.id === g1.id)!.channels.map((ch) => ch.id)).toEqual([
      b.id,
      a.id,
    ]);
    expect(groups.items.find((x) => x.id === g2.id)!.channels.map((ch) => ch.id)).toEqual([
      c.id,
      a.id,
    ]);
  });
});
