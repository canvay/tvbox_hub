import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import type { ExternalLiveSource, LiveGroup, ParsedLiveGroup } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

const TXT = `央视频道,#genre#
CCTV-1,http://a.example.com/cctv1.m3u8$高清#http://b.example.com/cctv1.m3u8$标清
密码频道_1234,#genre#
某台,http://c.example.com/x.m3u8`;

async function makeApp(fetchFn: typeof fetch = async () => new Response(TXT, { status: 200 })) {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig, fetchFn });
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

async function addSource(req: (p: string, i?: RequestInit) => Promise<Response>) {
  const res = await req("/api/external-live-sources", {
    method: "POST",
    body: JSON.stringify({ name: "我的直播", url: "https://live.example.com/tv.txt" }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as ExternalLiveSource;
}

describe("外部直播源鉴权与 CRUD", () => {
  it("管理端点未登录 401，url 唯一", async () => {
    const { req, rawApp } = await makeApp();
    expect((await rawApp("/api/external-live-sources")).status).toBe(401);
    const source = await addSource(req);
    // 首次添加自动抓取并识别格式
    expect(source.hasSnapshot).toBe(true);
    expect(source.category).toBe("txt");
    const dupe = await req("/api/external-live-sources", {
      method: "POST",
      body: JSON.stringify({ name: "重复", url: source.url }),
    });
    expect(dupe.status).toBe(409);
  });
});

describe("外部直播源抓取、只读解析与导入", () => {
  it("首次抓取失败仍创建记录且无快照；显式重新拉取后只读解析出组/频道/线路", async () => {
    let calls = 0;
    const { req } = await makeApp(async () => {
      calls += 1;
      if (calls === 1) throw new Error("首次抓取失败");
      return new Response(TXT, { status: 200 });
    });
    const source = await addSource(req);
    expect(source.hasSnapshot).toBe(false);
    expect(source.category).toBeUndefined();
    expect((await req(`/api/external-live-sources/${source.id}/parsed`)).status).toBe(422);

    const refreshed = await req(`/api/external-live-sources/${source.id}/raw`, { method: "POST" });
    expect(refreshed.status).toBe(200);
    expect(((await refreshed.json()) as { text: string }).text).toBe(TXT);

    const parsedRes = await req(`/api/external-live-sources/${source.id}/parsed`);
    expect(parsedRes.status).toBe(200);
    const parsed = (await parsedRes.json()) as { groups: ParsedLiveGroup[]; warnings: string[] };
    expect(parsed.warnings).toHaveLength(0);
    expect(parsed.groups).toHaveLength(2);
    expect(parsed.groups[0]!.channels[0]!.urls).toEqual([
      { url: "http://a.example.com/cctv1.m3u8", name: "高清" },
      { url: "http://b.example.com/cctv1.m3u8", name: "标清" },
    ]);
    expect(parsed.groups[1]!.password).toBe("1234");
  });

  it("首次添加即按快照自动识别分类：txt / m3u，列表与抓取结果均带出", async () => {
    const { req } = await makeApp();
    const source = await addSource(req);
    expect(source.hasSnapshot).toBe(true);
    expect(source.category).toBe("txt");
    const stored = await req(`/api/external-live-sources/${source.id}/raw`);
    expect(stored.status).toBe(200);
    expect(((await stored.json()) as { text: string }).text).toBe(TXT);

    const txtRefresh = await req(`/api/external-live-sources/${source.id}/raw`, { method: "POST" });
    expect(((await txtRefresh.json()) as { category: string }).category).toBe("txt");
    const listed = ((await (await req("/api/external-live-sources")).json()) as {
      items: ExternalLiveSource[];
    }).items;
    expect(listed.find((s) => s.id === source.id)?.category).toBe("txt");

    const m3u = "#EXTM3U\n#EXTINF:-1,CCTV-1\nhttp://a.example.com/cctv1.m3u8";
    const { req: m3uReq } = await makeApp(async () => new Response(m3u, { status: 200 }));
    const m3uSource = await addSource(m3uReq);
    expect(m3uSource.category).toBe("m3u");
    const m3uRefresh = await m3uReq(`/api/external-live-sources/${m3uSource.id}/raw`, {
      method: "POST",
    });
    expect(((await m3uRefresh.json()) as { category: string }).category).toBe("m3u");
  });

  it("连通性检测：2xx 为连通、非 2xx 为不通，均即时返回不落库", async () => {
    const { req } = await makeApp(async () => new Response("ok", { status: 200 }));
    const source = await addSource(req);
    const okRes = await req(`/api/external-live-sources/${source.id}/check`, { method: "POST" });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as { ok: boolean; latencyMs: number; reason: string | null };
    expect(okBody).toMatchObject({ ok: true, reason: null });
    expect(typeof okBody.latencyMs).toBe("number");

    const { req: failReq } = await makeApp(async () => new Response("nope", { status: 503 }));
    const failSource = await addSource(failReq);
    const failCheck = await failReq(`/api/external-live-sources/${failSource.id}/check`, {
      method: "POST",
    });
    expect(await failCheck.json()).toMatchObject({ ok: false, reason: "HTTP 503" });

    // 检测不改写快照：添加时抓取的快照与分类保持不变
    const listed = ((await (await req("/api/external-live-sources")).json()) as {
      items: ExternalLiveSource[];
    }).items;
    expect(listed.find((s) => s.id === source.id)?.hasSnapshot).toBe(true);
    expect(listed.find((s) => s.id === source.id)?.category).toBe("txt");
  });

  it("勾选导入频道：建组/频道，重复导入合并线路", async () => {
    const { req } = await makeApp();
    const source = await addSource(req);
    await req(`/api/external-live-sources/${source.id}/raw`, { method: "POST" });
    const parsed = ((await (await req(`/api/external-live-sources/${source.id}/parsed`)).json()) as {
      groups: ParsedLiveGroup[];
    }).groups;

    const importRes = await req(`/api/external-live-sources/${source.id}/import`, {
      method: "POST",
      body: JSON.stringify({ groups: [parsed[0]] }),
    });
    expect(importRes.status).toBe(200);
    const stats = (await importRes.json()) as { groupsCreated: number; channelsCreated: number };
    expect(stats).toMatchObject({ groupsCreated: 1, channelsCreated: 1 });

    const again = await req(`/api/external-live-sources/${source.id}/import`, {
      method: "POST",
      body: JSON.stringify({
        groups: [
          {
            name: "央视频道",
            channels: [{ name: "CCTV-1", urls: ["http://d.example.com/new.m3u8"] }],
          },
        ],
      }),
    });
    expect(again.status).toBe(200);
    const after = (await again.json()) as { urlsMerged: number };
    expect(after.urlsMerged).toBe(1);

    const lives = (await (await req("/api/lives")).json()) as { items: LiveGroup[] };
    const group = lives.items.find((g) => g.name === "央视频道")!;
    expect(group.channels[0]!.urls).toHaveLength(3);
  });
});
