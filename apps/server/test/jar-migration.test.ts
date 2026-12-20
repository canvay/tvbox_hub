import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDb, migrateDb } from "../src/db/index.js";

/**
 * 票 34 存量迁移：0025 把接口级 jar 字符串转为 Jar 包绑定，并为无 jar 的 Java 接口
 * 按最早引用方案的 spider 回填，最后删除 jar 列。
 * 这里重建 0025 执行前的旧状态，再应用 0025 SQL，验证迁移逻辑本身。
 */
function apply0025(sqlite: import("better-sqlite3").Database.Database) {
  const sqlPath = fileURLToPath(
    new URL("../drizzle/0025_migrate-site-jar-and-drop-column.sql", import.meta.url),
  );
  const statements = readFileSync(sqlPath, "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) sqlite.exec(statement);
}

function buildOldState(sqlite: import("better-sqlite3").Database.Database) {
  const now = Date.now();
  sqlite.exec(`
    INSERT INTO \`profiles\` (\`name\`, \`slug\`, \`created_at\`) VALUES ('早方案','early',${now}), ('晚方案','late',${now});
    INSERT INTO \`sites\` (\`name\`, \`type\`, \`url\`, \`spider_type\`, \`jar\`, \`created_at\`, \`updated_at\`) VALUES
      ('自带 jar', 3, 'csp_OWN', 'java', 'https://j.example.com/own.jar;md5;abc', ${now}, ${now}),
      ('复用已有包', 3, 'csp_REUSE', 'java', 'https://j.example.com/own.jar', ${now}, ${now}),
      ('靠方案 spider', 3, 'csp_PROFILE', 'java', NULL, ${now}, ${now});
    -- sites 的 host 可空，无需补
    INSERT INTO \`spider_jars\` (\`name\`, \`url\`) VALUES ('预置包','https://j.example.com/preexisting.jar');
    -- 让「靠方案 spider」同时被两个方案引用，早方案的 spider 应先建并被绑定
    UPDATE \`profiles\` SET \`spider_id\` = (SELECT \`id\` FROM \`spider_jars\`) WHERE \`slug\` = 'late';
    INSERT INTO \`spider_jars\` (\`name\`, \`url\`) VALUES ('早包','https://j.example.com/early.jar');
    UPDATE \`profiles\` SET \`spider_id\` = (SELECT \`id\` FROM \`spider_jars\` WHERE \`url\`='https://j.example.com/early.jar') WHERE \`slug\` = 'early';
    INSERT INTO \`profile_sites\` (\`profile_id\`, \`site_id\`) VALUES
      ((SELECT \`id\` FROM \`profiles\` WHERE \`slug\`='late'), (SELECT \`id\` FROM \`sites\` WHERE \`url\`='csp_PROFILE')),
      ((SELECT \`id\` FROM \`profiles\` WHERE \`slug\`='early'), (SELECT \`id\` FROM \`sites\` WHERE \`url\`='csp_PROFILE'));
  `);
}

describe("存量 jar 绑定迁移（0025）", () => {
  it("自带 jar 转绑定、复用已有包、空 jar Java 接口按最早方案 spider 绑定，jar 列删除", () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb); // 已含 0025；先删掉 jar 列以重建旧状态
    const { sqlite } = appDb;
    // 0011 与 0024 的表结构：jar_id 列存在、jar 列存在
    sqlite.exec("ALTER TABLE `sites` ADD COLUMN `jar` TEXT;");
    // 清空迁移产生的默认方案数据，避免 slug 冲突
    sqlite.exec(
      "DELETE FROM `profile_sites`; DELETE FROM `profiles`; DELETE FROM `spider_jars`; DELETE FROM `sites`;",
    );
    buildOldState(sqlite);

    apply0025(sqlite);

    const cols = (sqlite.prepare("PRAGMA table_info(sites)").all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    expect(cols).not.toContain("jar");
    expect(cols).toContain("jar_id");

    const rows = sqlite
      .prepare(
        "SELECT s.url, j.url AS jar_url FROM `sites` s LEFT JOIN `spider_jars` j ON j.id = s.jar_id ORDER BY s.id",
      )
      .all() as Array<{ url: string; jar_url: string | null }>;
    const byUrl = Object.fromEntries(rows.map((r) => [r.url, r.jar_url]));
    expect(byUrl["csp_OWN"]).toBe("https://j.example.com/own.jar");
    expect(byUrl["csp_REUSE"]).toBe("https://j.example.com/own.jar");
    expect(byUrl["csp_PROFILE"]).toBe("https://j.example.com/early.jar");
  });

  it("迁移后的 jar 包拆出独立 md5 与后缀", () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const { sqlite } = appDb;
    sqlite.exec("ALTER TABLE `sites` ADD COLUMN `jar` TEXT;");
    sqlite.exec(
      "DELETE FROM `profile_sites`; DELETE FROM `profiles`; DELETE FROM `spider_jars`; DELETE FROM `sites`;",
    );
    buildOldState(sqlite);
    apply0025(sqlite);

    const own = sqlite
      .prepare("SELECT md5, url_suffix FROM `spider_jars` WHERE url = ?")
      .get("https://j.example.com/own.jar") as
      { md5: string | null; url_suffix: string | null } | undefined;
    expect(own?.md5).toBe("abc");
    expect(own?.url_suffix).toBe(";md5;abc");
  });
});
