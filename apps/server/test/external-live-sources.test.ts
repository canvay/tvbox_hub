import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { importExternalLiveSource } from "../src/routes/external-live-sources.js";
import { importedSource } from "../src/source.js";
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

describe("外部直播源 type 固定为 0", () => {
  it("添加时不填 type 固定写入 0；请求体显式带 type 也被忽略", async () => {
    const { req } = await makeApp();
    const source = await addSource(req);
    expect(source.type).toBe("0");
    const listed = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items;
    expect(listed.find((s) => s.id === source.id)?.type).toBe("0");

    const forced = await req("/api/external-live-sources", {
      method: "POST",
      body: JSON.stringify({
        name: "强制类型",
        url: "https://force.example.com/tv.txt",
        type: "9",
      }),
    });
    expect(forced.status).toBe(201);
    expect(((await forced.json()) as ExternalLiveSource).type).toBe("0");
  });

  it("导入源保留其 type，编辑不传 type 不改写既有类型", async () => {
    const { req, appDb } = await makeApp();
    await importExternalLiveSource(
      appDb.db,
      {
        name: "导入源",
        url: "https://import.example.com/tv.txt",
        type: "5",
      },
      importedSource({ type: "external-config", id: 1, name: "测试配置" }),
    );
    const imported = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items.find((s) => s.name === "导入源")!;
    expect(imported.type).toBe("5");

    const edited = await req(`/api/external-live-sources/${imported.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "导入源改名" }),
    });
    expect(edited.status).toBe(200);
    expect(((await edited.json()) as ExternalLiveSource).type).toBe("5");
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
    const listed = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items;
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

  it("连通性检测：即时返回并落库健康状态，不改写快照", async () => {
    const { req } = await makeApp(async () => new Response("ok", { status: 200 }));
    const source = await addSource(req);

    // 未检测：默认未测、lastCheck 为空
    const before = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items.find((s) => s.id === source.id)!;
    expect(before.healthStatus).toBe("unknown");
    expect(before.lastCheck).toBeNull();

    const okRes = await req(`/api/external-live-sources/${source.id}/check`, { method: "POST" });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      ok: boolean;
      latencyMs: number;
      reason: string | null;
    };
    expect(okBody).toMatchObject({ ok: true, reason: null });
    expect(typeof okBody.latencyMs).toBe("number");

    const afterOk = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items.find((s) => s.id === source.id)!;
    expect(afterOk.healthStatus).toBe("ok");
    expect(afterOk.lastCheck).toMatchObject({ ok: true, reason: null });
    expect(typeof afterOk.lastCheck!.checkedAt).toBe("string");

    const { req: failReq } = await makeApp(async () => new Response("nope", { status: 503 }));
    const failSource = await addSource(failReq);
    const failCheck = await failReq(`/api/external-live-sources/${failSource.id}/check`, {
      method: "POST",
    });
    expect(await failCheck.json()).toMatchObject({ ok: false, reason: "HTTP 503" });
    const afterFail = (
      (await (await failReq("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items.find((s) => s.id === failSource.id)!;
    expect(afterFail.healthStatus).toBe("failed");
    expect(afterFail.lastCheck).toMatchObject({ ok: false, reason: "HTTP 503" });

    // 检测不改写快照：添加时抓取的快照与分类保持不变
    expect(afterOk.hasSnapshot).toBe(true);
    expect(afterOk.category).toBe("txt");
  });

  it("首次添加与重新拉取只刷快照、不写健康状态", async () => {
    const { req } = await makeApp();
    const source = await addSource(req);
    expect(source.healthStatus).toBe("unknown");
    expect(source.lastCheck).toBeNull();

    const refreshed = await req(`/api/external-live-sources/${source.id}/raw`, { method: "POST" });
    expect(refreshed.status).toBe(200);
    const listed = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items.find((s) => s.id === source.id)!;
    expect(listed.healthStatus).toBe("unknown");
    expect(listed.lastCheck).toBeNull();
  });

  it("勾选导入频道：建组/频道，重复导入合并线路", async () => {
    const { req } = await makeApp();
    const source = await addSource(req);
    await req(`/api/external-live-sources/${source.id}/raw`, { method: "POST" });
    const parsed = (
      (await (await req(`/api/external-live-sources/${source.id}/parsed`)).json()) as {
        groups: ParsedLiveGroup[];
      }
    ).groups;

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

describe("外部直播源批量端点", () => {
  it("鉴权与参数校验：未登录 401，非法 id/超上限 400，空数组返回零统计", async () => {
    const { req, rawApp } = await makeApp();
    const unauth = await rawApp("/api/external-live-sources/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [1] }),
      headers: { "Content-Type": "application/json" },
    });
    expect(unauth.status).toBe(401);

    const invalid = [[0], [-1], ["x"], Array.from({ length: 101 }, (_, i) => i + 1)];
    for (const ids of invalid) {
      const res = await req("/api/external-live-sources/batch/check", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      expect(res.status).toBe(400);
    }
    expect(
      await (
        await req("/api/external-live-sources/batch/delete", {
          method: "POST",
          body: JSON.stringify({ ids: [] }),
        })
      ).json(),
    ).toEqual({ deleted: 0, missing: 0 });
    expect(
      await (
        await req("/api/external-live-sources/batch/check", {
          method: "POST",
          body: JSON.stringify({ ids: [] }),
        })
      ).json(),
    ).toEqual({ checked: 0, missing: 0, results: [] });
  });

  it("批量删除：只删指定、去重、不存在计 missing", async () => {
    const { req } = await makeApp();
    const a = await addSource(req);
    const bRes = await req("/api/external-live-sources", {
      method: "POST",
      body: JSON.stringify({ name: "第二个", url: "https://live2.example.com/tv.txt" }),
    });
    expect(bRes.status).toBe(201);
    const b = (await bRes.json()) as ExternalLiveSource;

    const res = await req("/api/external-live-sources/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [a.id, a.id, 99999] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 1, missing: 1 });

    const listed = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items;
    expect(listed.map((s) => s.id)).toEqual([b.id]);
  });

  it("批量检测：并发探测并落库健康，反馈统计，成功/失败结果均正确", async () => {
    const { req } = await makeApp(async (url) =>
      url.includes("fail")
        ? new Response("nope", { status: 503 })
        : new Response(TXT, { status: 200 }),
    );
    const okSource = await addSource(req);
    const failRes = await req("/api/external-live-sources", {
      method: "POST",
      body: JSON.stringify({ name: "失效源", url: "https://fail.example.com/tv.txt" }),
    });
    expect(failRes.status).toBe(201);
    const failSource = (await failRes.json()) as ExternalLiveSource;

    const res = await req("/api/external-live-sources/batch/check", {
      method: "POST",
      body: JSON.stringify({ ids: [okSource.id, failSource.id, 99999] }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      checked: number;
      missing: number;
      results: Array<{ ok: boolean; latencyMs: number; reason: string | null }>;
    };
    expect(body.checked).toBe(2);
    expect(body.missing).toBe(1);
    expect(body.results.map((r) => r.ok)).toEqual([true, false]);

    const listed = (
      (await (await req("/api/external-live-sources")).json()) as {
        items: ExternalLiveSource[];
      }
    ).items;
    expect(listed.find((s) => s.id === okSource.id)?.healthStatus).toBe("ok");
    expect(listed.find((s) => s.id === failSource.id)?.healthStatus).toBe("failed");
    expect(listed.find((s) => s.id === failSource.id)?.lastCheck?.reason).toBe("HTTP 503");
  });
});
