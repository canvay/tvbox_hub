import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import type {
  DataSource,
  ExternalLiveSource,
  LiveGroup,
  ResourceSite,
  Site,
} from "@tvbox-hub/shared";

/** /api/lives/channels 返回的频道形态（多一个 groupIds） */
type ChannelDto = LiveGroup["channels"][number] & { groupIds: number[] };

/**
 * #184 数据身份字段：来源（手动添加 / 从哪个外部源导入 / 存量留空）与
 * 添加、更新时间。测试经 HTTP 接口观察行为。
 */

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

const SAMPLE_CONFIG = JSON.stringify({
  sites: [
    { key: "a", name: "导入好站", type: 1, api: "https://import.example.com/api.php/provide/vod" },
  ],
  lives: [{ name: "导入直播", url: "https://import.example.com/live.txt", type: "0" }],
});

const LIVE_TXT = `央视频道,#genre#
CCTV-1,http://a.example.com/cctv1.m3u8
卫视频道,#genre#
卫视,http://b.example.com/weishi.m3u8`;

/** 上游：配置地址返回示例配置，其余（直播订阅）返回直播 txt */
const upstreamFetch: typeof fetch = async (input) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = url.endsWith("/c.json") ? SAMPLE_CONFIG : LIVE_TXT;
  return new Response(body, { status: 200 });
};

type Req = (path: string, init?: RequestInit) => Promise<Response>;

async function makeApp(fetchFn: typeof fetch = upstreamFetch) {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig, fetchFn });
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
  const post = async <T>(path: string, body: unknown): Promise<T> => {
    const res = await req(path, { method: "POST", body: JSON.stringify(body) });
    expect(res.status, `${path} → ${res.status}`).toBe(201);
    return (await res.json()) as T;
  };
  return { req, post, appDb };
}

const manual: DataSource = { kind: "manual", ref: null, name: null };
const importedFrom = (type: string, id: number, name: string): DataSource => ({
  kind: "import",
  ref: `${type}:${id}`,
  name,
});

/** 新建一个外部数据源（配置地址）作为导入来源 */
async function addExternalConfig(req: Req, name = "聚合配置") {
  const res = await req("/api/external-configs", {
    method: "POST",
    body: JSON.stringify({ name, url: "https://hub.example.com/c.json" }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: number; name: string };
}

async function listItems<T>(req: Req, path: string): Promise<T[]> {
  const body = (await (await req(path)).json()) as { items: T[] } | T[];
  return Array.isArray(body) ? body : body.items;
}

describe("站点接口的来源与时间", () => {
  it("手动新建记为手动添加、默认下架，并返回添加与更新时间", async () => {
    const { req, post } = await makeApp();
    const created = await post<Site>("/api/sites", {
      name: "示例采集站",
      type: 1,
      url: "https://manual.example.com/api.php/provide/vod",
    });
    expect(created.source).toEqual(manual);
    expect(created.listingStatus).toBe("unlisted");
    expect(created.updatedAt).toBe(created.createdAt);

    const listed = await listItems<Site>(req, "/api/sites");
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      source: manual,
      listingStatus: "unlisted",
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    });
  });

  it("编辑时可以修改来源：改为从外部数据源导入、清空、或保持不变", async () => {
    const { req, post } = await makeApp();
    const external = await addExternalConfig(req, "改来源用的配置");
    const created = await post<Site>("/api/sites", {
      name: "示例采集站",
      type: 1,
      url: "https://manual.example.com/api.php/provide/vod",
    });

    // 改成「导入 · 聚合配置」
    const toImport = await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ source: { type: "external-config", id: external.id } }),
    });
    expect(toImport.status).toBe(200);
    const changed = (await toImport.json()) as Site;
    expect(changed.source).toEqual(importedFrom("external-config", external.id, "改来源用的配置"));
    expect(new Date(changed.updatedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(created.updatedAt).getTime(),
    );

    // 不带 source 字段的编辑不改动来源
    const renamed = (await (
      await req(`/api/sites/${created.id}`, {
        method: "PUT",
        body: JSON.stringify({ remark: "只改备注" }),
      })
    ).json()) as Site;
    expect(renamed.source).toEqual(changed.source);
    expect(Date.parse(renamed.updatedAt)).toBeGreaterThanOrEqual(Date.parse(created.updatedAt));

    // 清空来源
    const cleared = await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ source: null }),
    });
    expect(((await cleared.json()) as Site).source).toBeNull();

    // 改回手动添加
    const backToManual = await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ source: "manual" }),
    });
    expect(((await backToManual.json()) as Site).source).toEqual(manual);
  });

  it("来源取值不合法或指向不存在的外部源时返回 400", async () => {
    const { req, post } = await makeApp();
    const created = await post<Site>("/api/sites", {
      name: "示例采集站",
      type: 1,
      url: "https://manual.example.com/api.php/provide/vod",
    });
    for (const source of [
      "手动添加",
      "",
      { type: "external-config", id: 999 },
      { type: "external-live-source", id: 999 },
      { type: "external-site", id: 1 },
      { type: "external-config", id: "1" },
      { type: "external-config" },
      42,
    ]) {
      const res = await req(`/api/sites/${created.id}`, {
        method: "PUT",
        body: JSON.stringify({ source }),
      });
      expect(res.status, JSON.stringify(source)).toBe(400);
    }
    // 新建同样校验
    const badCreate = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "坏来源",
        type: 1,
        url: "https://bad.example.com/api.php/provide/vod",
        source: { type: "external-config", id: 999 },
      }),
    });
    expect(badCreate.status).toBe(400);
  });

  it("存量接口的来源留空，编辑其他字段后仍然留空", async () => {
    const { req, appDb } = await makeApp();
    const now = Date.now();
    appDb.sqlite.exec(`
      INSERT INTO \`sites\` (\`name\`, \`type\`, \`url\`, \`source_type\`, \`source_ref\`, \`source_name\`, \`created_at\`, \`updated_at\`)
      VALUES ('存量接口', 1, 'https://legacy.example.com/api.php/provide/vod', NULL, NULL, NULL, ${now}, ${now});
    `);
    const legacy = (await listItems<Site>(req, "/api/sites"))[0]!;
    expect(legacy.source).toBeNull();

    const res = await req(`/api/sites/${legacy.id}`, {
      method: "PUT",
      body: JSON.stringify({ remark: "整理备注" }),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Site).source).toBeNull();
  });
});

describe("站点的来源与时间", () => {
  it("手动新建记为手动添加、默认下架；编辑可修改来源", async () => {
    const { req, post } = await makeApp();
    const created = await post<ResourceSite>("/api/resource-sites", {
      host: "site.example.com",
      name: "手动站点",
    });
    expect(created.source).toEqual(manual);
    expect(created.listingStatus).toBe("unlisted");

    const listed = await listItems<ResourceSite>(req, "/api/resource-sites");
    expect(listed[0]).toMatchObject({
      source: manual,
      listingStatus: "unlisted",
      createdAt: created.createdAt,
    });

    const external = await addExternalConfig(req, "站点来源配置");
    const res = await req(`/api/resource-sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ source: { type: "external-config", id: external.id } }),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as ResourceSite).source).toEqual(
      importedFrom("external-config", external.id, "站点来源配置"),
    );
  });

  it("来源取值不合法时返回 400", async () => {
    const { req, post } = await makeApp();
    const created = await post<ResourceSite>("/api/resource-sites", {
      host: "site.example.com",
      name: "手动站点",
    });
    const res = await req(`/api/resource-sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ source: "手动添加" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("频道组与频道的来源与时间", () => {
  const groupBody = { name: "央视频道" };
  const channelBody = {
    name: "CCTV-1",
    urls: ["http://a.example.com/cctv1.m3u8"],
  };

  it("手动新建的频道组与频道记为手动添加、默认下架，并带时间", async () => {
    const { req, post } = await makeApp();
    const group = await post<LiveGroup>("/api/lives", groupBody);
    expect(group.source).toEqual(manual);
    expect(group.listingStatus).toBe("unlisted");
    expect(group.updatedAt).toBe(group.createdAt);

    await post<LiveGroup>(`/api/lives/${group.id}/channels`, channelBody);
    const channel = await post<ChannelDto>("/api/lives/channels", {
      name: "CCTV-2",
      urls: ["http://a.example.com/cctv2.m3u8"],
    });
    expect(channel.source).toEqual(manual);
    expect(channel.listingStatus).toBe("unlisted");

    const groups = await listItems<LiveGroup>(req, "/api/lives");
    expect(groups[0]).toMatchObject({ source: manual, listingStatus: "unlisted" });
    expect(groups[0]!.channels[0]).toMatchObject({ name: "CCTV-1", source: manual });
    const channels = await listItems<ChannelDto>(req, "/api/lives/channels");
    expect(channels).toHaveLength(2);
    for (const channel of channels) {
      expect(channel).toMatchObject({
        source: manual,
        listingStatus: "unlisted",
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
    }
  });

  it("编辑频道组与频道时可以修改来源，不带 source 则保持不变", async () => {
    const { req, post } = await makeApp();
    const external = await addExternalConfig(req, "直播来源配置");
    const group = await post<LiveGroup>("/api/lives", groupBody);
    const channel = await post<ChannelDto>(`/api/lives/${group.id}/channels`, channelBody);

    const groupRes = await req(`/api/lives/${group.id}`, {
      method: "PUT",
      body: JSON.stringify({
        name: group.name,
        source: { type: "external-config", id: external.id },
      }),
    });
    expect(groupRes.status).toBe(200);
    expect(((await groupRes.json()) as LiveGroup).source).toEqual(
      importedFrom("external-config", external.id, "直播来源配置"),
    );

    const channelRes = await req(`/api/lives/channels/${channel.id}`, {
      method: "PUT",
      body: JSON.stringify({ source: { type: "external-config", id: external.id } }),
    });
    expect(channelRes.status).toBe(200);
    expect(((await channelRes.json()) as LiveGroup).source).toEqual(
      importedFrom("external-config", external.id, "直播来源配置"),
    );

    // 只改名称不带 source：来源不变
    const channelRename = await req(`/api/lives/channels/${channel.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "CCTV-1 综合" }),
    });
    expect(((await channelRename.json()) as LiveGroup).source).toEqual(
      importedFrom("external-config", external.id, "直播来源配置"),
    );
    const groupRename = await req(`/api/lives/${group.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "央视" }),
    });
    expect(((await groupRename.json()) as LiveGroup).source).toEqual(
      importedFrom("external-config", external.id, "直播来源配置"),
    );

    const bad = await req(`/api/lives/${group.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: group.name, source: { type: "external-config", id: 999 } }),
    });
    expect(bad.status).toBe(400);
  });

  it("调整频道归属或组内顺序会刷新对应频道与频道组的更新时间", async () => {
    const { req, post } = await makeApp();
    const groupA = await post<LiveGroup>("/api/lives", groupBody);
    const groupB = await post<LiveGroup>("/api/lives", { name: "卫视" });
    const channel = await post<ChannelDto>(`/api/lives/${groupA.id}/channels`, channelBody);
    const channelBefore = (await listItems<LiveGroup>(req, "/api/lives/channels")).find(
      (c) => c.id === channel.id,
    )!;
    const groupBefore = (await listItems<LiveGroup>(req, "/api/lives")).find(
      (g) => g.id === groupB.id,
    )!;

    const res = await req(`/api/lives/channels/${channel.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [groupA.id, groupB.id] }),
    });
    expect(res.status).toBe(200);

    const channelAfter = (await listItems<LiveGroup>(req, "/api/lives/channels")).find(
      (c) => c.id === channel.id,
    )!;
    const groupAfter = (await listItems<LiveGroup>(req, "/api/lives")).find(
      (g) => g.id === groupB.id,
    )!;
    expect(channelAfter.updatedAt > channelBefore.updatedAt).toBe(true);
    expect(groupAfter.updatedAt > groupBefore.updatedAt).toBe(true);
    expect(channelAfter.createdAt).toBe(channel.createdAt);

    // 归属没有变化的提交不刷新更新时间
    const unchanged = await req(`/api/lives/channels/${channel.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [groupB.id, groupA.id] }),
    });
    expect(unchanged.status).toBe(200);
    const channelIdle = (await listItems<ChannelDto>(req, "/api/lives/channels")).find(
      (c) => c.id === channel.id,
    )!;
    expect(channelIdle.updatedAt).toBe(channelAfter.updatedAt);
  });
});

describe("外部直播源的来源与时间", () => {
  async function addManual(req: Req) {
    const res = await req("/api/external-live-sources", {
      method: "POST",
      body: JSON.stringify({ name: "我的直播", url: "https://manual.example.com/tv.txt" }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as ExternalLiveSource;
  }

  it("手动添加记为手动添加，没有上架状态，并带时间；编辑可修改来源", async () => {
    const { req } = await makeApp();
    const source = await addManual(req);
    expect(source.source).toEqual(manual);
    expect(source).not.toHaveProperty("listingStatus");
    expect(source.createdAt).toEqual(expect.any(String));
    expect(Date.parse(source.updatedAt)).toBeGreaterThanOrEqual(Date.parse(source.createdAt));

    const external = await addExternalConfig(req, "外部直播源来源配置");
    const res = await req(`/api/external-live-sources/${source.id}`, {
      method: "PUT",
      body: JSON.stringify({ source: { type: "external-config", id: external.id } }),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as ExternalLiveSource).source).toEqual(
      importedFrom("external-config", external.id, "外部直播源来源配置"),
    );

    const bad = await req(`/api/external-live-sources/${source.id}`, {
      method: "PUT",
      body: JSON.stringify({ source: "我手填的" }),
    });
    expect(bad.status).toBe(400);
  });

  it("重新拉取快照与连通性检测不改动来源", async () => {
    const { req } = await makeApp();
    const source = await addManual(req);
    await req(`/api/external-live-sources/${source.id}/raw`, { method: "POST" });
    const listed = (await listItems<ExternalLiveSource>(req, "/api/external-live-sources"))[0]!;
    expect(listed.source).toEqual(manual);
  });
});

describe("导入入口落来源", () => {
  it("全量配置导入必须指明外部数据源，否则 400", async () => {
    const { req } = await makeApp();
    const missing = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [{ name: "好站", type: 1, api: "https://x.example.com/api" }],
      }),
    });
    expect(missing.status).toBe(400);

    for (const source of [
      { type: "external-config", id: 999 },
      { type: "external-live-source", id: 1 },
      "manual",
      null,
    ]) {
      const res = await req("/api/sites/import", {
        method: "POST",
        body: JSON.stringify({
          source,
          sites: [{ name: "好站", type: 1, api: "https://x.example.com/api" }],
        }),
      });
      expect(res.status, JSON.stringify(source)).toBe(400);
    }
  });

  it("全量配置导入：新建的站点、站点接口、频道组、频道、外部直播源都记为从该外部数据源导入", async () => {
    const { req } = await makeApp();
    const external = await addExternalConfig(req, "聚合配置");
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source: { type: "external-config", id: external.id },
        sites: [
          {
            name: "导入好站",
            type: 1,
            api: "https://import.example.com/api.php/provide/vod",
          },
        ],
        lives: [
          {
            name: "导入直播",
            url: "https://import.example.com/live.txt",
            type: "0",
          },
        ],
        builtinLiveGroups: [
          {
            name: "内置组",
            channels: [{ name: "内置频道", urls: ["http://c.example.com/in.m3u8"] }],
          },
        ],
      }),
    });
    expect(res.status).toBe(200);

    const expected = importedFrom("external-config", external.id, "聚合配置");

    // 站点接口与自动新建的站点
    const interfaces = await listItems<Site>(req, "/api/sites");
    expect(interfaces).toHaveLength(1);
    expect(interfaces[0]).toMatchObject({ source: expected, listingStatus: "unlisted" });
    const resourceSites = await listItems<ResourceSite>(req, "/api/resource-sites");
    expect(resourceSites).toHaveLength(1);
    expect(resourceSites[0]).toMatchObject({
      host: "import.example.com",
      source: expected,
      listingStatus: "unlisted",
    });

    // 频道组与频道（内置直播）
    const groups = await listItems<LiveGroup>(req, "/api/lives");
    expect(groups.map((g) => g.name)).toEqual(["内置组"]);
    expect(groups[0]).toMatchObject({ source: expected, listingStatus: "unlisted" });
    expect(groups[0]!.channels[0]).toMatchObject({ source: expected, listingStatus: "unlisted" });

    // 外部直播源
    const externalLives = await listItems<ExternalLiveSource>(req, "/api/external-live-sources");
    expect(externalLives).toHaveLength(1);
    expect(externalLives[0]).toMatchObject({
      name: "导入直播",
      source: expected,
    });
  });

  it("全量配置导入命中有条目时不改动已有条目的来源", async () => {
    const { req, post } = await makeApp();
    const external = await addExternalConfig(req, "聚合配置");
    // 已有的手动条目：接口地址相同、频道组同名、外部直播源地址相同
    await post<Site>("/api/sites", {
      name: "手动好站",
      type: 1,
      url: "https://import.example.com/api.php/provide/vod",
    });
    const manualGroup = await post<LiveGroup>("/api/lives", { name: "内置组" });
    await post<LiveGroup>(`/api/lives/${manualGroup.id}/channels`, {
      name: "内置频道",
      urls: ["http://c.example.com/in.m3u8"],
    });
    await post<ExternalLiveSource>("/api/external-live-sources", {
      name: "手动直播",
      url: "https://import.example.com/live.txt",
    });

    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source: { type: "external-config", id: external.id },
        sites: [
          { name: "导入好站", type: 1, api: "https://import.example.com/api.php/provide/vod" },
        ],
        lives: [{ name: "导入直播", url: "https://import.example.com/live.txt", type: "0" }],
        builtinLiveGroups: [
          {
            name: "内置组",
            channels: [{ name: "新频道", urls: ["http://n.example.com/new.m3u8"] }],
          },
        ],
      }),
    });
    expect(res.status).toBe(200);

    const interfaces = await listItems<Site>(req, "/api/sites");
    expect(interfaces).toHaveLength(1);
    // 地址命中的手动接口被跳过，来源不变
    expect(interfaces[0]!.source).toEqual(manual);
    // 外部直播源站点地址命中：跳过、不覆盖属性与来源
    const externalLives = await listItems<ExternalLiveSource>(req, "/api/external-live-sources");
    expect(externalLives).toHaveLength(1);
    expect(externalLives[0]!.source).toEqual(manual);
    // 同名频道组归并：组与已有频道的来源不变，组内新增的频道记为导入
    const groups = await listItems<LiveGroup>(req, "/api/lives");
    const group = groups.find((g) => g.name === "内置组")!;
    expect(group.source).toEqual(manual);
    const byName = Object.fromEntries(group.channels.map((c) => [c.name, c]));
    expect(byName["内置频道"]!.source).toEqual(manual);
    expect(byName["新频道"]!.source).toEqual(
      importedFrom("external-config", external.id, "聚合配置"),
    );
  });

  /** 粘贴 txt 导入：是导入但没有对应的外部源 */
  const pasted: DataSource = { kind: "import", ref: null, name: null };

  it("粘贴直播 txt 导入的新条目记为导入（无外部源）", async () => {
    const { req } = await makeApp();
    const res = await req("/api/lives/import-txt", {
      method: "POST",
      body: JSON.stringify({ text: LIVE_TXT }),
    });
    expect(res.status).toBe(200);
    const groups = await listItems<LiveGroup>(req, "/api/lives");
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(group.source).toEqual({ kind: "import", ref: null, name: null });
      for (const channel of group.channels) {
        expect(channel.source).toEqual(pasted);
      }
    }
  });

  it("外部直播源详情页导入：新建的频道组与频道记为从该外部直播源导入", async () => {
    const { req, post } = await makeApp();
    const source = await post<ExternalLiveSource>("/api/external-live-sources", {
      name: "我的直播",
      url: "https://live.example.com/tv.txt",
    });
    expect(source.source).toEqual(manual);
    const expected = importedFrom("external-live-source", source.id, "我的直播");

    const res = await req(`/api/external-live-sources/${source.id}/import`, {
      method: "POST",
      body: JSON.stringify({
        groups: [
          {
            name: "央视频道",
            channels: [{ name: "CCTV-1", urls: ["http://a.example.com/cctv1.m3u8"] }],
          },
          {
            name: "自选组",
            channels: [{ name: "自选频道", urls: ["http://s.example.com/s.m3u8"] }],
          },
        ],
      }),
    });
    expect(res.status).toBe(200);

    // 央视组、CCTV-1 新建；自选组、自选频道新建——全部记为从该外部直播源导入
    const groups = await listItems<LiveGroup>(req, "/api/lives");
    expect(groups.map((g) => g.name).sort()).toEqual(["央视频道", "自选组"]);
    for (const group of groups) {
      expect(group.source).toEqual(expected);
      for (const channel of group.channels) {
        expect(channel.source).toEqual(expected);
      }
    }
    expect(
      groups
        .flatMap((g) => g.channels)
        .map((c) => c.name)
        .sort(),
    ).toEqual(["CCTV-1", "自选频道"]);
  });
});
