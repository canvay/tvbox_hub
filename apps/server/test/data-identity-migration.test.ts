import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";

/**
 * #184 存量初始化：0040 为站点、站点接口、频道、频道组补「来源」「上架状态」，
 * 为外部直播源补「来源」。这里重建 0040 执行前的旧库并写入存量数据，
 * 再单独应用 0040 SQL，验证存量数据完整、来源留空、四类对象默认下架。
 */
const MIGRATION = "0040_data-identity-and-listing-status.sql";
/** 本次迁移新增的列：表名 → 列名 */
const ADDED_COLUMNS: Record<string, string[]> = {
  resource_sites: ["source_type", "source_ref", "source_name", "listing_status"],
  sites: ["source_type", "source_ref", "source_name", "listing_status"],
  live_groups: ["source_type", "source_ref", "source_name", "listing_status"],
  live_channels: ["source_type", "source_ref", "source_name", "listing_status"],
  external_live_sources: ["source_type", "source_ref", "source_name"],
};

function applyMigration(sqlite: import("better-sqlite3").Database.Database) {
  const sqlPath = fileURLToPath(new URL(`../drizzle/${MIGRATION}`, import.meta.url));
  const statements = readFileSync(sqlPath, "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) sqlite.exec(statement);
}

/** 迁移到最新后，把 0040 新增的列与索引删掉，回到 0040 之前的结构 */
function buildOldSchema(sqlite: import("better-sqlite3").Database.Database) {
  for (const [table, columns] of Object.entries(ADDED_COLUMNS)) {
    if (columns.includes("listing_status")) {
      sqlite.exec(`DROP INDEX \`${table}_listing_status_idx\`;`);
    }
    for (const column of columns) {
      sqlite.exec(`ALTER TABLE \`${table}\` DROP COLUMN \`${column}\`;`);
    }
  }
}

function buildLegacyData(sqlite: import("better-sqlite3").Database.Database) {
  const now = Date.now();
  sqlite.exec(`
    INSERT INTO \`resource_sites\` (\`host\`, \`name\`, \`created_at\`, \`updated_at\`) VALUES
      ('legacy.example.com', '存量站点', ${now}, ${now});
    INSERT INTO \`sites\` (\`name\`, \`type\`, \`url\`, \`site_id\`, \`created_at\`, \`updated_at\`) VALUES
      ('存量接口', 1, 'https://legacy.example.com/api.php/provide/vod', 1, ${now}, ${now}),
      ('未关联接口', 1, 'https://orphan.example.com/api.php/provide/vod', NULL, ${now}, ${now});
    INSERT INTO \`live_groups\` (\`name\`, \`password\`, \`created_at\`, \`updated_at\`) VALUES
      ('存量组', 'pw', ${now}, ${now});
    INSERT INTO \`live_channels\` (\`name\`, \`urls\`, \`created_at\`, \`updated_at\`) VALUES
      ('存量频道', '[{"url":"http://live.example.com/a.m3u8"}]', ${now}, ${now});
    INSERT INTO \`live_channel_groups\` (\`channel_id\`, \`group_id\`, \`sort_order\`) VALUES (1, 1, 0);
    INSERT INTO \`external_live_sources\` (\`name\`, \`url\`, \`type\`, \`created_at\`, \`updated_at\`) VALUES
      ('存量外部直播源', 'https://legacy.example.com/live.txt', '0', ${now}, ${now});
  `);
}

/** 建一个带登录态的 app，返回请求辅助函数 */
async function makeApp(sqlitePath = ":memory:") {
  const appDb = createDb(sqlitePath);
  migrateDb(appDb);
  const app = createApp({
    db: appDb,
    auth: { username: "admin", password: "secret123", secret: "test-secret", ttlHours: 1 },
  });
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
  return { appDb, req };
}

describe("数据身份字段与存量初始化迁移（0040）", () => {
  it("旧库存量数据迁移后完整保留，来源为空，四类对象状态为下架", async () => {
    const { appDb, req } = await makeApp();
    const { sqlite } = appDb;
    buildOldSchema(sqlite);
    buildLegacyData(sqlite);

    applyMigration(sqlite);

    // 站点：原有字段完整，来源留空，下架
    const sites = ((await (await req("/api/resource-sites")).json()) as { items: unknown[] })
      .items as Array<Record<string, unknown>>;
    expect(sites).toHaveLength(1);
    expect(sites[0]).toMatchObject({
      host: "legacy.example.com",
      name: "存量站点",
      source: null,
      listingStatus: "unlisted",
    });
    expect(sites[0]!.interfaceCount).toBe(1);

    // 站点接口：两条都在（含未关联），来源留空，下架
    const interfaces = ((await (await req("/api/sites")).json()) as { items: unknown[] })
      .items as Array<Record<string, unknown>>;
    expect(interfaces).toHaveLength(2);
    for (const row of interfaces) {
      expect(row.source).toBeNull();
      expect(row.listingStatus).toBe("unlisted");
    }
    expect(interfaces.map((r) => r.url)).toEqual([
      "https://legacy.example.com/api.php/provide/vod",
      "https://orphan.example.com/api.php/provide/vod",
    ]);

    // 频道组及其频道归属关系完整，来源留空，下架
    const groups = ((await (await req("/api/lives")).json()) as { items: unknown[] })
      .items as Array<Record<string, unknown>>;
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      name: "存量组",
      password: "pw",
      source: null,
      listingStatus: "unlisted",
    });
    expect(groups[0]!.channels as unknown[]).toHaveLength(1);

    // 频道：来源留空，下架
    const channels = ((await (await req("/api/lives/channels")).json()) as { items: unknown[] })
      .items as Array<Record<string, unknown>>;
    expect(channels).toHaveLength(1);
    expect(channels[0]).toMatchObject({
      name: "存量频道",
      groupIds: [1],
      source: null,
      listingStatus: "unlisted",
    });

    // 外部直播源：只记来源（留空），没有上架状态
    const external = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: unknown[];
      }
    ).items as Array<Record<string, unknown>>;
    expect(external).toHaveLength(1);
    expect(external[0]).toMatchObject({
      name: "存量外部直播源",
      url: "https://legacy.example.com/live.txt",
      source: null,
    });
    expect(external[0]).not.toHaveProperty("listingStatus");
  });

  it("直接取默认值新建的条目一律下架，外部直播源表没有上架状态列", () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const { sqlite } = appDb;
    const columns = (table: string) =>
      (sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
        (c) => c.name,
      );
    for (const table of ["resource_sites", "sites", "live_groups", "live_channels"]) {
      expect(columns(table), table).toEqual(expect.arrayContaining(ADDED_COLUMNS[table]!));
    }
    expect(columns("external_live_sources")).not.toContain("listing_status");

    const now = Date.now();
    sqlite.exec(`
      INSERT INTO \`resource_sites\` (\`host\`, \`name\`, \`created_at\`, \`updated_at\`) VALUES ('a.example.com','a',${now},${now});
      INSERT INTO \`sites\` (\`name\`, \`type\`, \`url\`, \`created_at\`, \`updated_at\`) VALUES ('s',1,'https://a.example.com',${now},${now});
      INSERT INTO \`live_groups\` (\`name\`, \`created_at\`, \`updated_at\`) VALUES ('g',${now},${now});
      INSERT INTO \`live_channels\` (\`name\`, \`urls\`, \`created_at\`, \`updated_at\`) VALUES ('c','[]',${now},${now});
    `);
    const statuses = (table: string) =>
      sqlite.prepare(`SELECT listing_status FROM \`${table}\``).all() as Array<{
        listing_status: string;
      }>;
    expect(statuses("resource_sites")).toEqual([{ listing_status: "unlisted" }]);
    expect(statuses("sites")).toEqual([{ listing_status: "unlisted" }]);
    expect(statuses("live_groups")).toEqual([{ listing_status: "unlisted" }]);
    expect(statuses("live_channels")).toEqual([{ listing_status: "unlisted" }]);
  });
});
