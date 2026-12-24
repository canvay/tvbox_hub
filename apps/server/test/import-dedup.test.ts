import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

const okFetch: typeof fetch = async () =>
  new Response(JSON.stringify({ code: 1, list: [] }), { status: 200 });

async function makeApp() {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig, fetchFn: okFetch });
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
  const config = await req("/api/external-configs", {
    method: "POST",
    body: JSON.stringify({
      name: "聚合配置",
      url: "https://hub.example.com/c.json",
      text: "{}",
    }),
  });
  const source = { type: "external-config", id: ((await config.json()) as { id: number }).id };
  return { req, source };
}

interface DuplicateDetail {
  field: "接口地址" | "站点地址" | "线路地址";
  value: string;
  existingKind: "站点接口" | "外部直播源" | "频道";
  existingName: string;
  existingId: number;
  name?: string;
}

interface ImportBody {
  imported: number;
  livesImported: number;
  skipped: string[];
  duplicateSkipped: DuplicateDetail[];
  parsesImported: number;
  parsesUpdated: number;
  spidersImported: number;
  spidersUpdated: number;
}

describe("#185 导入防重复：接口地址", () => {
  it("精确字符串比对：大小写、末尾斜杠、查询参数均视为不同，只有完全一致才跳过且不覆盖", async () => {
    const { req, source } = await makeApp();
    const canonical = "https://api.example.com/provide/vod";
    const manual = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "手动好站",
        type: 1,
        url: canonical,
        remark: "人工整理备注",
      }),
    });
    const manualSite = (await manual.json()) as { id: number; name: string };

    const variants = [canonical.toUpperCase(), `${canonical}/`, `${canonical}?from=import`];
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source,
        sites: [
          ...variants.map((api, i) => ({ name: `变体${i}`, type: 1, api })),
          { name: "完全重复", type: 1, api: canonical },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ImportBody;
    expect(body.imported).toBe(3);
    expect(body.duplicateSkipped).toEqual([
      {
        field: "接口地址",
        value: canonical,
        existingKind: "站点接口",
        existingName: "手动好站",
        existingId: manualSite.id,
        name: "完全重复",
      },
    ]);
    expect(body.skipped.some((s) => s.includes(canonical) && s.includes("手动好站"))).toBe(true);

    const items = (
      (await (await req("/api/sites")).json()) as {
        items: Array<{ id: number; name: string; remark: string | null }>;
      }
    ).items;
    expect(items.find((s) => s.id === manualSite.id)).toMatchObject({
      name: "手动好站",
      remark: "人工整理备注",
    });
    expect(items.map((s) => s.name)).toEqual(expect.arrayContaining(["变体0", "变体1", "变体2"]));
    expect(items.some((s) => s.name === "完全重复")).toBe(false);
  });
});

describe("#185 导入防重复：站点地址（外部直播源订阅地址）", () => {
  it("精确字符串比对：命中已有外部直播源时跳过、不覆盖属性，大小写不同视为不同", async () => {
    const { req, source } = await makeApp();
    const canonical = "https://live.example.com/tv.txt";
    const created = await req("/api/external-live-sources", {
      method: "POST",
      body: JSON.stringify({ name: "手动直播", url: canonical, type: "0", epg: "原EPG" }),
    });
    expect(created.status).toBe(201);
    const existing = (await created.json()) as { id: number; name: string };

    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source,
        lives: [
          { name: "改名导入直播", url: canonical, type: "5", epg: "新EPG" },
          { name: "大写变体", url: canonical.toUpperCase() },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ImportBody;
    expect(body.livesImported).toBe(1);
    expect(body.duplicateSkipped).toEqual([
      {
        field: "站点地址",
        value: canonical,
        existingKind: "外部直播源",
        existingName: "手动直播",
        existingId: existing.id,
        name: "改名导入直播",
      },
    ]);
    expect(body.skipped.some((s) => s.includes(canonical) && s.includes("手动直播"))).toBe(true);

    const items = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: Array<{ id: number; name: string; type: string | null; epg: string | null }>;
      }
    ).items;
    expect(items.find((s) => s.id === existing.id)).toMatchObject({
      name: "手动直播",
      type: "0",
      epg: "原EPG",
    });
    expect(items.some((s) => s.name === "改名导入直播")).toBe(false);
    expect(items.some((s) => s.name === "大写变体")).toBe(true);
  });
});

describe("#185 导入防重复：线路地址", () => {
  it("粘贴直播 txt：按线路地址精确去重，命中已有频道时跳过并报明细，新线路仍合并", async () => {
    const { req } = await makeApp();
    const first = await req("/api/lives/import-txt", {
      method: "POST",
      body: JSON.stringify({
        text: [
          "央视频道,#genre#",
          "CCTV-1,http://a.example.com/1.m3u8#http://b.example.com/1.m3u8$高清",
          "",
          "其他,#genre#",
          "别组频道,http://c.example.com/1.m3u8",
        ].join("\n"),
      }),
    });
    expect(first.status).toBe(200);
    const before = (
      (await (await req("/api/lives")).json()) as {
        items: Array<{
          id: number;
          name: string;
          channels: Array<{
            id: number;
            name: string;
            urls: Array<{ url: string; name?: string }>;
          }>;
        }>;
      }
    ).items;
    const cctv1 = before.find((g) => g.name === "央视频道")!.channels[0]!;
    const other = before.find((g) => g.name === "其他")!.channels[0]!;

    const second = await req("/api/lives/import-txt", {
      method: "POST",
      body: JSON.stringify({
        text: [
          "央视频道,#genre#",
          "CCTV-1,http://a.example.com/1.m3u8#http://a.example.com/1.m3u8$高清#http://b.example.com/1.m3u8$高清#http://d.example.com/1.m3u8",
          "新频道,http://c.example.com/1.m3u8#http://e.example.com/1.m3u8",
          "",
          "空组,#genre#",
          "孤立频道,http://a.example.com/1.m3u8",
        ].join("\n"),
      }),
    });
    expect(second.status).toBe(200);
    const body = (await second.json()) as {
      groupsCreated: number;
      channelsCreated: number;
      urlsMerged: number;
      duplicateSkipped: DuplicateDetail[];
      skipped: string[];
    };
    expect(body.groupsCreated).toBe(0);
    expect(body.channelsCreated).toBe(1);
    expect(body.urlsMerged).toBe(1);
    expect(body.duplicateSkipped).toEqual(
      expect.arrayContaining([
        {
          field: "线路地址",
          value: "http://a.example.com/1.m3u8",
          existingKind: "频道",
          existingName: "CCTV-1",
          existingId: cctv1.id,
          name: "CCTV-1",
        },
        {
          field: "线路地址",
          value: "http://b.example.com/1.m3u8",
          existingKind: "频道",
          existingName: "CCTV-1",
          existingId: cctv1.id,
          name: "CCTV-1",
        },
        {
          field: "线路地址",
          value: "http://c.example.com/1.m3u8",
          existingKind: "频道",
          existingName: "别组频道",
          existingId: other.id,
          name: "新频道",
        },
      ]),
    );
    expect(body.duplicateSkipped).toHaveLength(5);
    expect(
      body.skipped.some((s) => s.includes("http://c.example.com/1.m3u8") && s.includes("别组频道")),
    ).toBe(true);

    const after = (
      (await (await req("/api/lives")).json()) as {
        items: Array<{
          name: string;
          channels: Array<{ name: string; urls: Array<{ url: string; name?: string }> }>;
        }>;
      }
    ).items;
    expect(after.some((g) => g.name === "空组")).toBe(false);
    const afterCctv1 = after
      .find((g) => g.name === "央视频道")!
      .channels.find((c) => c.name === "CCTV-1")!;
    expect(afterCctv1.urls).toEqual([
      { url: "http://a.example.com/1.m3u8" },
      { url: "http://b.example.com/1.m3u8", name: "高清" },
      { url: "http://d.example.com/1.m3u8" },
    ]);
  });

  it("线路地址不做归一化：大小写、末尾斜杠、查询参数都算不同线路", async () => {
    const { req } = await makeApp();
    const canonical = "http://v.example.com/live.m3u8";
    await req("/api/lives/import-txt", {
      method: "POST",
      body: JSON.stringify({ text: `组,#genre#\n频道,${canonical}` }),
    });
    const variants = [canonical.toUpperCase(), `${canonical}/`, `${canonical}?token=1`];
    const res = await req("/api/lives/import-txt", {
      method: "POST",
      body: JSON.stringify({ text: `组,#genre#\n频道,${variants.join("#")}#${canonical}` }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      urlsMerged: number;
      duplicateSkipped: DuplicateDetail[];
    };
    expect(body.urlsMerged).toBe(3);
    expect(body.duplicateSkipped).toHaveLength(1);
    expect(body.duplicateSkipped[0]!.value).toBe(canonical);
  });

  it("外部直播源详情页导入与全量配置内置直播：重复线路跳过，其余归并/合并/覆盖行为不变", async () => {
    const { req, source } = await makeApp();
    const els = await req("/api/external-live-sources", {
      method: "POST",
      body: JSON.stringify({ name: "我的直播", url: "https://els.example.com/tv.txt" }),
    });
    const elsId = ((await els.json()) as { id: number }).id;

    const first = await req(`/api/external-live-sources/${elsId}/import`, {
      method: "POST",
      body: JSON.stringify({
        groups: [
          {
            name: "央视频道",
            channels: [{ name: "CCTV-1", urls: ["http://a.example.com/cctv1.m3u8"] }],
          },
        ],
      }),
    });
    expect(first.status).toBe(200);
    const again = await req(`/api/external-live-sources/${elsId}/import`, {
      method: "POST",
      body: JSON.stringify({
        groups: [
          {
            name: "央视频道",
            channels: [
              {
                name: "CCTV-1",
                urls: ["http://a.example.com/cctv1.m3u8", "http://b.example.com/cctv1.m3u8"],
              },
            ],
          },
        ],
      }),
    });
    expect(again.status).toBe(200);
    const againBody = (await again.json()) as {
      groupsCreated: number;
      channelsCreated: number;
      urlsMerged: number;
      duplicateSkipped: DuplicateDetail[];
      skipped: string[];
    };
    expect(againBody).toMatchObject({ groupsCreated: 0, channelsCreated: 0, urlsMerged: 1 });
    expect(againBody.duplicateSkipped).toEqual([
      expect.objectContaining({
        field: "线路地址",
        value: "http://a.example.com/cctv1.m3u8",
        existingKind: "频道",
        existingName: "CCTV-1",
      }),
    ]);
    expect(againBody.skipped.some((s) => s.includes("http://a.example.com/cctv1.m3u8"))).toBe(true);

    // 全量配置导入：内置直播线路命中跳过，解析器/爬虫包带 overwrite 仍覆盖更新
    await req("/api/parses", {
      method: "POST",
      body: JSON.stringify({ name: "旧解析器", type: 0, url: "https://parse.example.com/jx.php" }),
    });
    const jarRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "旧爬虫包", url: "https://jar.example.com/spider.jar" }),
    });
    expect(jarRes.status).toBe(201);
    const full = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source,
        builtinLiveGroups: [
          {
            name: "央视频道",
            channels: [
              {
                name: "CCTV-1",
                urls: ["http://a.example.com/cctv1.m3u8", "http://b.example.com/cctv1.m3u8"],
              },
            ],
          },
        ],
        parses: [
          { name: "新解析器", type: 1, url: "https://parse.example.com/jx.php", overwrite: true },
        ],
        spiders: [{ name: "新爬虫包", url: "https://jar.example.com/spider.jar", overwrite: true }],
      }),
    });
    expect(full.status).toBe(200);
    const fullBody = (await full.json()) as ImportBody;
    expect(fullBody.parsesUpdated).toBe(1);
    expect(fullBody.spidersUpdated).toBe(1);
    expect(fullBody.duplicateSkipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "线路地址", value: "http://a.example.com/cctv1.m3u8" }),
        expect.objectContaining({ field: "线路地址", value: "http://b.example.com/cctv1.m3u8" }),
      ]),
    );
    expect(fullBody.skipped.some((s) => s.includes("http://a.example.com/cctv1.m3u8"))).toBe(true);
    const parses = (
      (await (await req("/api/parses")).json()) as { items: Array<{ name: string; type: number }> }
    ).items;
    expect(parses).toHaveLength(1);
    expect(parses[0]).toMatchObject({ name: "新解析器", type: 1 });
  });
});

describe("#185 导入预览标记", () => {
  it("/api/external-configs/:id/parsed 标出命中身份的「已存在 · 将跳过」及归并/覆盖标记", async () => {
    const { req } = await makeApp();
    const api = "https://api.example.com/provide/vod";
    const liveUrl = "https://live.example.com/tv.txt";
    const lineUrl = "http://line.example.com/cctv1.m3u8";
    const parseUrl = "https://parse.example.com/jx.php";
    const jarUrl = "https://jar.example.com/spider.jar";

    await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ name: "已有接口", type: 1, url: api }),
    });
    await req("/api/external-live-sources", {
      method: "POST",
      body: JSON.stringify({ name: "已有直播源", url: liveUrl }),
    });
    const group = await req("/api/lives", {
      method: "POST",
      body: JSON.stringify({ name: "内置组" }),
    });
    await req(`/api/lives/${((await group.json()) as { id: number }).id}/channels`, {
      method: "POST",
      body: JSON.stringify({ name: "已有频道", urls: [lineUrl] }),
    });
    await req("/api/parses", {
      method: "POST",
      body: JSON.stringify({ name: "已有解析器", type: 0, url: parseUrl }),
    });
    await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "已有爬虫包", url: jarUrl }),
    });

    const snapshot = JSON.stringify({
      sites: [
        { name: "重复接口", type: 1, api },
        { name: "新接口", type: 1, api: "https://new.example.com/api.php" },
      ],
      lives: [
        { name: "重复直播源", url: liveUrl },
        {
          group: "内置组",
          channels: [
            { name: "已有频道", urls: [lineUrl] },
            { name: "新频道", urls: ["http://line.example.com/new.m3u8"] },
          ],
        },
      ],
      parses: [{ name: "重复解析器", type: 0, url: parseUrl }],
      spider: jarUrl,
    });
    const cfg = await req("/api/external-configs", {
      method: "POST",
      body: JSON.stringify({
        name: "预检配置",
        url: "https://hub.example.com/preview.json",
        text: snapshot,
      }),
    });
    const cfgId = ((await cfg.json()) as { id: number }).id;
    const res = await req(`/api/external-configs/${cfgId}/parsed`);
    expect(res.status).toBe(200);
    const parsed = (await res.json()) as {
      sites: Array<{ name: string; existing?: boolean }>;
      lives: Array<{ name: string; sourceExists?: boolean }>;
      builtinLiveGroups: Array<{
        name: string;
        groupExists?: boolean;
        duplicateLineCount?: number;
      }>;
      parses: Array<{ existing?: boolean }>;
      spiders: Array<{ existing?: boolean }>;
    };
    expect(parsed.sites.map((s) => s.existing)).toEqual([true, false]);
    expect(parsed.lives.map((l) => l.sourceExists)).toEqual([true]);
    expect(parsed.builtinLiveGroups[0]).toMatchObject({
      name: "内置组",
      groupExists: true,
      duplicateLineCount: 1,
    });
    expect(parsed.parses.map((p) => p.existing)).toEqual([true]);
    expect(parsed.spiders.map((s) => s.existing)).toEqual([true]);
  });
});
