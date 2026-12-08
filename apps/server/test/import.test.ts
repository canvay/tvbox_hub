import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { parseTvboxConfig } from "@tvbox-hub/shared";
import type { ParsedSiteEntry, Site } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

async function makeApp(fetchFn: typeof fetch) {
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
  return { req };
}

const okFetch: typeof fetch = async () =>
  new Response(JSON.stringify({ code: 1, list: [] }), { status: 200 });

const SAMPLE_CONFIG = JSON.stringify({
  sites: [
    { key: "a", name: "好站", type: 1, api: "https://good.example.com/api.php/provide/vod" },
    { key: "b", name: "缺api", type: 1 },
    { key: "c", name: "坏type", type: 9, api: "https://x.com/api.php/provide/vod" },
    { key: "d", name: "重复站", type: 1, api: "https://good.example.com/api.php/provide/vod" },
    { key: "e", name: "爬虫源", type: 3, api: "csp_XXX" },
  ],
});

describe("parseTvboxConfig 纯函数", () => {
  it("提取合法条目、跳过非法条目并给出 warnings、批内去重", () => {
    const { sites, warnings } = parseTvboxConfig(SAMPLE_CONFIG);
    expect(sites.map((s) => s.name)).toEqual(["好站", "爬虫源"]);
    expect(sites[0]!.type).toBe(1);
    expect(sites[1]!.type).toBe(3);
    expect(sites[1]!.api).toBe("csp_XXX");
    expect(warnings).toHaveLength(3);
    expect(warnings.some((w) => w.includes("缺少 api"))).toBe(true);
    expect(warnings.some((w) => w.includes("type 必须是"))).toBe(true);
    expect(warnings.some((w) => w.includes("重复"))).toBe(true);
  });

  it("非法 JSON / 无 sites 数组抛出明确错误", () => {
    expect(() => parseTvboxConfig("<html>err</html>")).toThrow("不是合法 JSON");
    expect(() => parseTvboxConfig(JSON.stringify({ storeHouse: [] }))).toThrow("sites 数组");
  });

  it("容忍社区配置的注释与尾逗号，字符串内 // 原样保留", () => {
    const loose = `{
//数据接口
"sites": [
  { "key": "a", "name": "注释配置站", "type": 1, "api": "https://loose.example.com/api.php/provide/vod", }, // 行尾注释
  /* 块注释 */
  { "key": "b", "name": "第二站", "type": 1, "api": "https://loose.example.com/2/vod", },
],}`;
    const { sites, warnings } = parseTvboxConfig(loose);
    expect(sites).toHaveLength(2);
    expect(sites[0]!.api).toBe("https://loose.example.com/api.php/provide/vod");
    expect(warnings).toHaveLength(0);
  });
});

describe("导入端点", () => {
  let req: (path: string, init?: RequestInit) => Promise<Response>;

  beforeAll(async () => {
    ({ req } = await makeApp(okFetch));
  });

  it("预览：解析远程配置并标记库内已存在", async () => {
    // 预览的 stub：抓取地址返回样例配置文本
    const configFetch: typeof fetch = async () => new Response(SAMPLE_CONFIG, { status: 200 });
    const { req: reqCfg } = await makeApp(configFetch);
    // 先手工建一个与样例 api 相同的站点
    const addRes = await reqCfg("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "已有站",
        type: 1,
        url: "https://good.example.com/api.php/provide/vod",
      }),
    });
    expect(addRes.status, `预置站点失败: ${await addRes.text()}`).toBe(201);

    const res = await reqCfg("/api/sites/import/preview", {
      method: "POST",
      body: JSON.stringify({ url: "https://remote.example.com/config.json" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      sites: Array<ParsedSiteEntry & { existing: boolean }>;
      warnings: string[];
    };
    expect(body.sites.map((s) => s.name)).toEqual(["好站", "爬虫源"]);
    expect(body.sites[0]!.existing).toBe(true); // 库内已有
    expect(body.sites[1]!.existing).toBe(false);
    expect(body.warnings).toHaveLength(3);
  });

  it("导入：创建站点并自动测活（type 3 保持未测）", async () => {
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [
          { name: "导入好站", type: 1, api: "https://import-ok.example.com/api.php/provide/vod" },
          { name: "导入爬虫", type: 3, api: "csp_IMPORT" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      imported: number;
      skipped: string[];
      checkResults: Array<{ name: string; ok: boolean | null }>;
    };
    expect(body.imported).toBe(2);
    expect(body.checkResults.find((r) => r.name === "导入好站")!.ok).toBe(true);
    expect(body.checkResults.find((r) => r.name === "导入爬虫")!.ok).toBeNull();

    const list = (await (await req("/api/sites")).json()) as { items: Site[] };
    const byName = Object.fromEntries(list.items.map((s) => [s.name, s]));
    expect(byName["导入好站"]!.healthStatus).toBe("ok");
    expect(byName["导入爬虫"]!.healthStatus).toBe("unknown");
  });

  it("导入：库内重复与批内重复都跳过", async () => {
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [
          { name: "导入好站", type: 1, api: "https://import-ok.example.com/api.php/provide/vod" },
          { name: "批内重复", type: 1, api: "https://import-ok.example.com/api.php/provide/vod" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { imported: number; skipped: string[] };
    expect(body.imported).toBe(0);
    expect(body.skipped).toHaveLength(2);
  });

  it("导入：测活失败时站点仍创建但标记 failed（不丢数据）", async () => {
    const { req: req2 } = await makeApp(
      async () => new Response("err", { status: 503 }),
    );
    const res = await req2("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [{ name: "导入坏站", type: 1, api: "https://bad.example.com/api.php/provide/vod" }],
      }),
    });
    expect(res.status).toBe(200);
    const list = (await (await req2("/api/sites")).json()) as { items: Site[] };
    expect(list.items.some((s) => s.name === "导入坏站" && s.healthStatus === "failed")).toBe(true);
  });

  it("GitHub raw 直连失败时自动回退镜像，via 标注来源", async () => {
    const mirrorFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://gh-proxy.org/")) {
        return new Response(SAMPLE_CONFIG, { status: 200 });
      }
      // 直连 raw.githubusercontent.com：模拟 TLS 握手被重置
      throw new Error("schannel: failed to receive handshake");
    };
    const { req: reqM } = await makeApp(mirrorFetch);

    const res = await reqM("/api/sites/import/preview", {
      method: "POST",
      body: JSON.stringify({
        url: "https://raw.githubusercontent.com/maoystv/6/main/000.json",
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { via: string; sites: ParsedSiteEntry[] };
    expect(body.via).toContain("gh-proxy.org");
    expect(body.sites.length).toBeGreaterThan(0);
  });

  it("直连与镜像全部失败时错误汇总各来源", async () => {
    const failAll: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://gh-proxy.org/")) {
        return new Response("proxy err", { status: 503 });
      }
      throw new Error("connection reset");
    };
    const { req: reqF } = await makeApp(failAll);

    const res = await reqF("/api/sites/import/preview", {
      method: "POST",
      body: JSON.stringify({
        url: "https://raw.githubusercontent.com/maoystv/6/main/000.json",
      }),
    });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("直连");
    expect(body.error).toContain("gh-proxy.org");
  });

  it("预览抓取失败与空选择给出明确错误", async () => {
    const { req: req3 } = await makeApp(async () => {
      throw new Error("connect refused");
    });
    const preview = await req3("/api/sites/import/preview", {
      method: "POST",
      body: JSON.stringify({ url: "https://unreachable.example.com/config.json" }),
    });
    expect(preview.status).toBe(502);
    expect(((await preview.json()) as { error: string }).error).toContain("抓取失败");

    const badUrl = await req3("/api/sites/import/preview", {
      method: "POST",
      body: JSON.stringify({ url: "ftp://x" }),
    });
    expect(badUrl.status).toBe(400);

    const empty = await req3("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({ sites: [] }),
    });
    expect(empty.status).toBe(400);
  });
});
