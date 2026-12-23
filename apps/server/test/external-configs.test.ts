import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import type { ExternalConfig, Site } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

/** 配置导入必须指明来源外部数据源（#184）：用到导入的用例自建一个并记下 id */
let IMPORT_SOURCE: { type: "external-config"; id: number };

async function makeApp(fetchFn?: typeof fetch) {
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

const SAMPLE_CONFIG = JSON.stringify({
  sites: [
    { key: "a", name: "好站", type: 1, api: "https://a.example.com/api.php/provide/vod" },
    { key: "b", name: "好站二", type: 1, api: "https://b.example.com/api.php/provide/vod" },
  ],
});

const okFetch: typeof fetch = async () => new Response(SAMPLE_CONFIG, { status: 200 });

describe("外部数据源鉴权", () => {
  it("全部端点未登录 401", async () => {
    const { rawApp } = await makeApp(okFetch);
    expect((await rawApp("/api/external-configs")).status).toBe(401);
    expect(
      (
        await rawApp("/api/external-configs", {
          method: "POST",
          body: JSON.stringify({ name: "x", url: "https://x.com/c.json" }),
        })
      ).status,
    ).toBe(401);
    expect((await rawApp("/api/external-configs/1/check", { method: "POST" })).status).toBe(401);
    expect(
      (
        await rawApp("/api/site-checks/batch", {
          method: "POST",
          body: JSON.stringify({ checks: [{ type: 1, api: "https://x.com/api" }] }),
        })
      ).status,
    ).toBe(401);
  });
});

describe("外部数据源 CRUD", () => {
  it("新建校验矩阵：名称/URL/备注；同一 URL 可存多条记录", async () => {
    const { req } = await makeApp(okFetch);

    const created = await req("/api/external-configs", {
      method: "POST",
      body: JSON.stringify({
        name: "儿童模式源",
        url: "https://src.example.com/config.json",
        remark: "备用",
      }),
    });
    const body = (await created.json()) as ExternalConfig;
    expect(created.status).toBe(201);
    expect(body.name).toBe("儿童模式源");
    expect(body.hasConfigJson).toBe(true);
    expect(body.lastFetchedAt).not.toBeNull();
    expect(body.lastCheckStatus).toBe("unknown");
    expect(body.lastCheckedAt).toBeNull();
    expect(body.lastCheckLatencyMs).toBeNull();

    const cases: Array<{ body: Record<string, unknown>; error: string }> = [
      { body: { name: "", url: "https://x.com/c.json" }, error: "名称不能为空" },
      { body: { name: "x".repeat(51), url: "https://x.com/c.json" }, error: "名称不能超过 50 字" },
      { body: { name: "ok", url: "ftp://x.com/c.json" }, error: "http(s)" },
      {
        body: { name: "ok", url: "https://x.com/" + "a".repeat(500) },
        error: "配置地址不能超过 500 字",
      },
      {
        body: { name: "ok", url: "https://x.com/c.json", remark: "x".repeat(201) },
        error: "备注不能超过 200 字",
      },
    ];
    for (const { body: bad, error } of cases) {
      const res = await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify(bad),
      });
      expect(res.status, `${JSON.stringify(bad)} 应 400`).toBe(400);
      expect(((await res.json()) as { error: string }).error).toContain(error);
    }

    // URL 不要求唯一：同一地址可存不同名称的两条
    const again = await req("/api/external-configs", {
      method: "POST",
      body: JSON.stringify({ name: "另一条", url: "https://src.example.com/config.json" }),
    });
    expect(again.status).toBe(201);

    const list = (await (await req("/api/external-configs")).json()) as { items: ExternalConfig[] };
    expect(list.items).toHaveLength(2);
  });

  it("编辑与删除；检测后编辑不清空检测结果", async () => {
    const { req } = await makeApp(okFetch);
    const created = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "旧名", url: "https://src.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;

    // 先检测写回结果
    const check = (await (
      await req(`/api/external-configs/${created.id}/check`, { method: "POST" })
    ).json()) as { ok: boolean; siteCount: number | null; latencyMs: number; via?: string };
    expect(check.ok).toBe(true);
    expect(check.siteCount).toBe(2);
    expect(check.via).toBe("直连");
    expect(check.latencyMs).toBeGreaterThanOrEqual(0);

    // 编辑：只改名称，URL/检测结果不动
    const updated = (await (
      await req(`/api/external-configs/${created.id}`, {
        method: "PUT",
        body: JSON.stringify({ name: "新名" }),
      })
    ).json()) as ExternalConfig;
    expect(updated.name).toBe("新名");
    expect(updated.url).toBe("https://src.example.com/config.json");
    expect(updated.lastCheckStatus).toBe("ok");
    expect(updated.lastCheckSiteCount).toBe(2);
    expect(updated.lastCheckedAt).not.toBeNull();
    expect(updated.lastCheckLatencyMs).toBeGreaterThanOrEqual(0);

    const del = await req(`/api/external-configs/${created.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    const gone = await req(`/api/external-configs/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "x" }),
    });
    expect(gone.status).toBe(404);
  });

  it("地址级检测：抓取失败写回 fail + 原因摘要", async () => {
    const failFetch: typeof fetch = async () => {
      throw new Error("connection refused");
    };
    const { req } = await makeApp(failFetch);
    const created = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "死源", url: "https://dead.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;

    const check = (await (
      await req(`/api/external-configs/${created.id}/check`, { method: "POST" })
    ).json()) as {
      ok: boolean;
      siteCount: number | null;
      reason: string | null;
      latencyMs: number;
    };
    expect(check.ok).toBe(false);
    expect(check.siteCount).toBeNull();
    expect(check.reason).toContain("connection refused");
    expect(check.latencyMs).toBeGreaterThanOrEqual(0);

    const after = (await (await req("/api/external-configs")).json()) as {
      items: ExternalConfig[];
    };
    expect(after.items[0]!.lastCheckStatus).toBe("fail");
    expect(after.items[0]!.lastCheckReason).toContain("connection refused");
    expect(after.items[0]!.lastCheckedAt).not.toBeNull();
    expect(after.items[0]!.lastCheckLatencyMs).toBeGreaterThanOrEqual(0);
  });
});

describe("配置原文快照（新增即落库 / GET 读取 / POST 重新拉取）", () => {
  it("新增即抓取落库；GET 读快照；POST 重新拉取并覆盖", async () => {
    const updated = JSON.stringify({
      sites: [
        { key: "c", name: "新站", type: 1, api: "https://c.example.com/api.php/provide/vod" },
      ],
    });
    let calls = 0;
    const changingFetch: typeof fetch = async () => {
      calls += 1;
      return new Response(calls === 1 ? SAMPLE_CONFIG : updated, { status: 200 });
    };
    const { req } = await makeApp(changingFetch);
    const created = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "可看源", url: "https://view.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;
    expect(created.hasConfigJson).toBe(true);
    expect(created.lastFetchVia).toBe("直连");
    expect(created.lastFetchedAt).not.toBeNull();

    // 新增后 GET 直接命中快照（不访问网络）
    const read = await req(`/api/external-configs/${created.id}/raw`);
    expect(((await read.json()) as { text: string }).text).toBe(SAMPLE_CONFIG);

    // POST 重新拉取并覆盖
    const res = await req(`/api/external-configs/${created.id}/raw`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { text: string }).text).toBe(updated);
    const reread = await req(`/api/external-configs/${created.id}/raw`);
    expect(((await reread.json()) as { text: string }).text).toBe(updated);

    const listed = (await (await req("/api/external-configs")).json()) as {
      items: ExternalConfig[];
    };
    expect(listed.items[0]!.hasConfigJson).toBe(true);
    expect(listed.items[0]!.lastFetchedAt).not.toBeNull();
    // 列表不携带大字段
    expect(listed.items[0]!.lastConfigJson).toBeNull();
  });

  it("解析页复用原文：不再请求网络，原样保存为快照", async () => {
    const reused = JSON.stringify({
      sites: [{ key: "r", name: "复用站", type: 1, api: "https://r.example.com/api" }],
    });
    let called = false;
    const forbiddenFetch: typeof fetch = async () => {
      called = true;
      throw new Error("不应请求网络");
    };
    const { req } = await makeApp(forbiddenFetch);
    const created = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({
          name: "复用源",
          url: "https://view.example.com/config.json",
          text: reused,
        }),
      })
    ).json()) as ExternalConfig;
    expect(created.hasConfigJson).toBe(true);
    expect(created.lastFetchVia).toBe("解析页复用");
    expect(called).toBe(false);
    const read = await req(`/api/external-configs/${created.id}/raw`);
    expect(((await read.json()) as { text: string }).text).toBe(reused);
  });

  it("不存在 / 新增抓取失败仍创建且快照空；重新拉取失败不覆盖旧快照", async () => {
    const { req } = await makeApp(okFetch);
    const missing = await req("/api/external-configs/9999/raw", { method: "POST" });
    expect(missing.status).toBe(404);

    // 新增时抓取失败：照常 201，快照为空
    const { req: failReq } = await makeApp(async () => {
      throw new Error("connection refused");
    });
    const createRes = await failReq("/api/external-configs", {
      method: "POST",
      body: JSON.stringify({ name: "死源", url: "https://dead.example.com/config.json" }),
    });
    expect(createRes.status).toBe(201);
    const dead = (await createRes.json()) as ExternalConfig;
    expect(dead.hasConfigJson).toBe(false);
    expect(dead.lastFetchedAt).toBeNull();
    const failed = await failReq(`/api/external-configs/${dead.id}/raw`, { method: "POST" });
    expect(failed.status).toBe(502);
    expect(((await failed.json()) as { error: string }).error).toContain("抓取失败");
    const after = await failReq(`/api/external-configs/${dead.id}/raw`);
    expect(((await after.json()) as { text: string | null }).text).toBeNull();

    // 已有快照时重新拉取失败：保留旧快照
    let once = true;
    const { req: flakyReq } = await makeApp(async () => {
      if (once) {
        once = false;
        return new Response(SAMPLE_CONFIG, { status: 200 });
      }
      throw new Error("connection refused");
    });
    const alive = (await (
      await flakyReq("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "抖动源", url: "https://flaky.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;
    expect(alive.hasConfigJson).toBe(true);
    const failedRefresh = await flakyReq(`/api/external-configs/${alive.id}/raw`, {
      method: "POST",
    });
    expect(failedRefresh.status).toBe(502);
    const kept = await flakyReq(`/api/external-configs/${alive.id}/raw`);
    expect(((await kept.json()) as { text: string }).text).toBe(SAMPLE_CONFIG);
  });
});

describe("配置原文解析（详情页只读快照）", () => {
  it("解析已存快照：返回四类块，且不再访问网络", async () => {
    let calls = 0;
    const fetchOnce: typeof fetch = async () => {
      calls += 1;
      if (calls > 1) throw new Error("详情页解析不应访问网络");
      return new Response(SAMPLE_CONFIG, { status: 200 });
    };
    const { req } = await makeApp(fetchOnce);
    const created = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "详情源", url: "https://detail.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;

    const res = await req(`/api/external-configs/${created.id}/parsed`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      sites: Array<{ name: string; api: string }>;
      lives: unknown[];
      parses: unknown[];
      spiders: unknown[];
      warnings: string[];
      via: string | null;
      fetchedAt: string | null;
    };
    expect(body.sites.map((s) => s.name)).toEqual(["好站", "好站二"]);
    expect(body.lives).toEqual([]);
    expect(body.parses).toEqual([]);
    expect(body.spiders).toEqual([]);
    expect(body.via).toBe("直连");
    expect(body.fetchedAt).not.toBeNull();
    expect(calls).toBe(1);
  });

  it("无快照 / 不存在 / 非法原文：返回明确错误", async () => {
    const { req } = await makeApp(async () => {
      throw new Error("connection refused");
    });
    const created = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "死源", url: "https://dead.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;
    const empty = await req(`/api/external-configs/${created.id}/parsed`);
    expect(empty.status).toBe(422);
    expect(((await empty.json()) as { error: string }).error).toContain("没有配置原文");

    const missing = await req("/api/external-configs/9999/parsed");
    expect(missing.status).toBe(404);

    const { req: badReq } = await makeApp();
    const bad = (await (
      await badReq("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({
          name: "非法源",
          url: "https://bad.example.com/config.json",
          text: "not json",
        }),
      })
    ).json()) as ExternalConfig;
    const invalid = await badReq(`/api/external-configs/${bad.id}/parsed`);
    expect(invalid.status).toBe(422);
    expect(((await invalid.json()) as { error: string }).error).toContain("解析失败");
  });
});

describe("站点级批量检测（不落库）", () => {
  it("按 {type, api} 并行探测，结果与请求顺序一致，不写 sites/health_checks", async () => {
    const checkFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://alive.")) {
        return new Response(JSON.stringify({ code: 1, list: [] }), { status: 200 });
      }
      throw new Error("no route to host");
    };
    const { req, appDb } = await makeApp(checkFetch);

    const res = await req("/api/site-checks/batch", {
      method: "POST",
      body: JSON.stringify({
        checks: [
          { type: 1, api: "https://alive.example.com/api.php/provide/vod" },
          { type: 1, api: "https://dead.example.com/api.php/provide/vod" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: Array<{
        api: string;
        ok: boolean;
        reason: string | null;
        targetHosts: Array<{ host: string; ok: boolean; latencyMs: number }>;
      }>;
    };
    expect(body.results.map((r) => r.api)).toEqual([
      "https://alive.example.com/api.php/provide/vod",
      "https://dead.example.com/api.php/provide/vod",
    ]);
    expect(body.results[0]!.ok).toBe(true);
    expect(body.results[0]!.targetHosts.map((t) => t.host)).toEqual(["alive.example.com"]);
    expect(body.results[1]!.ok).toBe(false);
    expect(body.results[1]!.reason).toContain("no route to host");
    expect(body.results[1]!.targetHosts[0]!.ok).toBe(false);

    // 纯探测：不产生任何库内数据
    const siteCount = appDb.sqlite.prepare("SELECT COUNT(*) AS n FROM sites").get() as {
      n: number;
    };
    const checkCount = appDb.sqlite.prepare("SELECT COUNT(*) AS n FROM health_checks").get() as {
      n: number;
    };
    expect(siteCount.n).toBe(0);
    expect(checkCount.n).toBe(0);
  });

  it("校验：空数组、超量、非法类型、空 api", async () => {
    const { req } = await makeApp();
    const empty = await req("/api/site-checks/batch", {
      method: "POST",
      body: JSON.stringify({ checks: [] }),
    });
    expect(empty.status).toBe(400);

    const tooMany = await req("/api/site-checks/batch", {
      method: "POST",
      body: JSON.stringify({
        checks: Array.from({ length: 101 }, (_, i) => ({ type: 1, api: `https://x${i}.com/api` })),
      }),
    });
    expect(tooMany.status).toBe(400);
    expect(((await tooMany.json()) as { error: string }).error).toContain("100");

    const badType = await req("/api/site-checks/batch", {
      method: "POST",
      body: JSON.stringify({ checks: [{ type: 9, api: "https://x.com/api" }] }),
    });
    expect(badType.status).toBe(400);

    const emptyApi = await req("/api/site-checks/batch", {
      method: "POST",
      body: JSON.stringify({ checks: [{ type: 1, api: "" }] }),
    });
    expect(emptyApi.status).toBe(400);
  });
});

describe("导入地址判重（地址一致跳过）", () => {
  it("地址一致直接跳过，备注/站点关联/检测历史不受影响；overwrite 也不覆盖", async () => {
    const { req, appDb } = await makeApp(okFetch);

    // 配置导入必须指明来源外部数据源（#184）：本用例专用一个，不影响其他用例的列表断言
    const config = await req("/api/external-configs", {
      method: "POST",
      // text 复用为快照，不请求网络
      body: JSON.stringify({
        name: "测试外部数据源",
        url: "https://hub.example.com/c.json",
        text: "{}",
      }),
    });
    IMPORT_SOURCE = { type: "external-config", id: ((await config.json()) as { id: number }).id };

    // 预置：一个带备注、所属站点有检测记录的接口
    const created = (await (
      await req("/api/sites", {
        method: "POST",
        body: JSON.stringify({
          name: "旧名",
          type: 4,
          url: "https://good.example.com/api.php/provide/vod",
          remark: "手动备注",
        }),
      })
    ).json()) as Site;
    const resourceSite = (await (
      await req("/api/resource-sites", {
        method: "POST",
        body: JSON.stringify({ host: "good.example.com", name: "归组站点" }),
      })
    ).json()) as { id: number };
    await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ siteId: resourceSite.id, remark: "手动备注" }),
    });
    appDb.sqlite
      .prepare(
        "INSERT INTO health_checks (site_id, ok, latency_ms, reason, checked_at) VALUES (?, 1, 42, NULL, ?)",
      )
      .run(resourceSite.id, Date.now());
    appDb.sqlite
      .prepare("UPDATE resource_sites SET health_status = 'ok' WHERE id = ?")
      .run(resourceSite.id);

    // 1) 不带 overwrite：跳过
    const skipRes = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source: IMPORT_SOURCE,
        sites: [{ name: "新名", type: 1, api: "https://good.example.com/api.php/provide/vod" }],
      }),
    });
    const skipBody = (await skipRes.json()) as {
      imported: number;
      updated: number;
      skipped: string[];
    };
    expect(skipBody.imported).toBe(0);
    expect(skipBody.updated).toBe(0);
    expect(skipBody.skipped.some((s) => s.includes("已存在"))).toBe(true);

    // 2) 带 overwrite 也跳过；只有新地址落库，旧条目一切不变
    const againRes = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source: IMPORT_SOURCE,
        sites: [
          {
            name: "新名",
            type: 1,
            api: "https://good.example.com/api.php/provide/vod",
            overwrite: true,
          },
          { name: "全新站", type: 1, api: "https://fresh.example.com/api.php/provide/vod" },
        ],
      }),
    });
    expect(againRes.status).toBe(200);
    const againBody = (await againRes.json()) as {
      imported: number;
      updated: number;
      skipped: string[];
    };
    expect(againBody.imported).toBe(1);
    expect(againBody.updated).toBe(0);
    expect(againBody.skipped.some((s) => s.includes("接口地址已存在"))).toBe(true);

    const list = (await (await req("/api/sites")).json()) as { items: Site[] };
    expect(list.items).toHaveLength(2);
    const unchanged = list.items.find(
      (s) => s.url === "https://good.example.com/api.php/provide/vod",
    )!;
    expect(unchanged.name).toBe("旧名");
    expect(unchanged.type).toBe(4);
    expect(unchanged.remark).toBe("手动备注");
    // 所属站点保留；健康状态归站点所有
    expect(unchanged.siteName).toBe("归组站点");
    const siteList = (await (await req("/api/resource-sites")).json()) as {
      items: Array<{ id: number; healthStatus: string }>;
    };
    expect(siteList.items.find((s) => s.id === resourceSite.id)!.healthStatus).toBe("ok");
    const history = appDb.sqlite
      .prepare("SELECT COUNT(*) AS n FROM health_checks WHERE site_id = ?")
      .get(resourceSite.id) as { n: number };
    expect(history.n).toBe(1);

    // 3) 批内重复且已存在：跳过旧地址，重复项只处理一次
    const dupeRes = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        source: IMPORT_SOURCE,
        sites: [
          {
            name: "A",
            type: 1,
            api: "https://fresh.example.com/api.php/provide/vod",
            overwrite: true,
          },
          {
            name: "B",
            type: 1,
            api: "https://fresh.example.com/api.php/provide/vod",
            overwrite: true,
          },
        ],
      }),
    });
    const dupeBody = (await dupeRes.json()) as {
      imported: number;
      updated: number;
      skipped: string[];
    };
    expect(dupeBody.imported).toBe(0);
    expect(dupeBody.updated).toBe(0);
    expect(dupeBody.skipped.some((s) => s.includes("接口地址已存在"))).toBe(true);
    expect(dupeBody.skipped.some((s) => s.includes("批内重复"))).toBe(true);
  });
});

describe("外部数据源批量端点", () => {
  it("鉴权与参数校验：未登录 401，非法 id/超上限 400，空数组返回零统计", async () => {
    const { req, rawApp } = await makeApp(okFetch);
    const unauth = await rawApp("/api/external-configs/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [1] }),
      headers: { "Content-Type": "application/json" },
    });
    expect(unauth.status).toBe(401);
    expect(
      (
        await rawApp("/api/external-configs/batch/check", {
          method: "POST",
          body: JSON.stringify({ ids: [1] }),
          headers: { "Content-Type": "application/json" },
        })
      ).status,
    ).toBe(401);

    const invalid = [[0], [-1], ["x"], Array.from({ length: 101 }, (_, i) => i + 1)];
    for (const ids of invalid) {
      const res = await req("/api/external-configs/batch/check", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      expect(res.status).toBe(400);
    }
    expect(
      await (
        await req("/api/external-configs/batch/delete", {
          method: "POST",
          body: JSON.stringify({ ids: [] }),
        })
      ).json(),
    ).toEqual({ deleted: 0, missing: 0 });
    expect(
      await (
        await req("/api/external-configs/batch/check", {
          method: "POST",
          body: JSON.stringify({ ids: [] }),
        })
      ).json(),
    ).toEqual({ checked: 0, missing: 0, results: [] });
  });

  it("批量删除：只删指定、去重、不存在计 missing", async () => {
    const { req } = await makeApp(okFetch);
    const a = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "甲", url: "https://a.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;
    const b = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "乙", url: "https://b.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;

    const res = await req("/api/external-configs/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [a.id, a.id, 99999] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 1, missing: 1 });

    const listed = (
      (await (await req("/api/external-configs")).json()) as { items: ExternalConfig[] }
    ).items;
    expect(listed.map((s) => s.id)).toEqual([b.id]);
  });

  it("批量检测：并发检测并落库结果，成功/失败统计正确", async () => {
    const { req } = await makeApp(async (url) =>
      String(url).includes("fail")
        ? new Response("nope", { status: 503 })
        : new Response(SAMPLE_CONFIG, { status: 200 }),
    );
    const okSource = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "好源", url: "https://good.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;
    const failSource = (await (
      await req("/api/external-configs", {
        method: "POST",
        body: JSON.stringify({ name: "坏源", url: "https://fail.example.com/config.json" }),
      })
    ).json()) as ExternalConfig;

    const res = await req("/api/external-configs/batch/check", {
      method: "POST",
      body: JSON.stringify({ ids: [okSource.id, failSource.id, 99999] }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      checked: number;
      missing: number;
      results: Array<{ ok: boolean; siteCount: number | null; reason: string | null }>;
    };
    expect(body.checked).toBe(2);
    expect(body.missing).toBe(1);
    expect(body.results.filter((r) => r.ok)).toHaveLength(1);
    expect(body.results.filter((r) => !r.ok)).toHaveLength(1);
    expect(body.results.find((r) => r.ok)?.siteCount).toBe(2);

    const listed = (
      (await (await req("/api/external-configs")).json()) as { items: ExternalConfig[] }
    ).items;
    expect(listed.find((s) => s.id === okSource.id)?.lastCheckStatus).toBe("ok");
    expect(listed.find((s) => s.id === okSource.id)?.lastCheckSiteCount).toBe(2);
    expect(listed.find((s) => s.id === failSource.id)?.lastCheckStatus).toBe("fail");
    expect(listed.find((s) => s.id === failSource.id)?.lastCheckReason).toContain("HTTP 503");
  });
});
