import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { extractSiteNameFromText, extractSiteIconFromText } from "../src/health/check.js";
import { resourceSites } from "../src/db/schema.js";
import type { ResourceSite } from "@tvbox-hub/shared";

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
  return { req, appDb };
}

describe("站点名称提取", () => {
  it("优先 HTML title，保留 '-' 后内容、仅去空白；其次 JSON name 字段", () => {
    expect(
      extractSiteNameFromText("<html><title>  好站 &nbsp;影视 - 官方站  </title></html>"),
    ).toBe("好站影视-官方站");
    expect(extractSiteNameFromText("<title>影视资源-最新地址</title>")).toBe("影视资源-最新地址");
    expect(extractSiteNameFromText("<title>Overlong</title>", 5)).toBeNull();
    expect(extractSiteNameFromText(JSON.stringify({ code: 1, name: "json站 - 副标题" }))).toBe(
      "json站-副标题",
    );
    expect(extractSiteNameFromText("no title here")).toBeNull();
  });

  it("图标抓取：优先 link rel=icon，相对地址按站点根解析；无 link 时用 /favicon.ico", () => {
    const base = "https://detect.example.com/";
    expect(
      extractSiteIconFromText('<link rel="icon" href="/static/logo.png"><title>站</title>', base),
    ).toBe("https://detect.example.com/static/logo.png");
    expect(
      extractSiteIconFromText(
        '<link rel="shortcut icon" href="https://cdn.example.com/f.ico">',
        base,
      ),
    ).toBe("https://cdn.example.com/f.ico");
    expect(extractSiteIconFromText("<title>站</title>", base)).toBe(
      "https://detect.example.com/favicon.ico",
    );
  });
});

describe("检测时更新站点名称", () => {
  it("单个与批量检测都按 title 更新名称，允许与已有站点重名", async () => {
    const fetchFn: typeof fetch = async () =>
      new Response("<html><title>新站名</title></html>", { status: 200 });
    const { req, appDb } = await makeApp(fetchFn);
    const created = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "detect.example.com", name: "旧名" }),
    });
    const site = (await created.json()) as ResourceSite;

    const checkRes = await req(`/api/resource-sites/${site.id}/check`, { method: "POST" });
    expect(checkRes.status).toBe(200);
    const result = (await checkRes.json()) as { name: string; ok: boolean };
    expect(result.ok).toBe(true);
    expect(result.name).toBe("新站名");
    const rows = appDb.db.select().from(resourceSites).all();
    expect(rows.find((r) => r.id === site.id)!.name).toBe("新站名");
    expect(rows.find((r) => r.id === site.id)!.iconUrl).toBe(
      "https://detect.example.com/favicon.ico",
    );

    // 批量检测：另一个站点也返回同名 → 两个站点都更新为新站名（名称允许重复）
    await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "detect2.example.com", name: "另一站" }),
    });
    const list = (await (await req("/api/resource-sites")).json()) as { items: ResourceSite[] };
    await req("/api/resource-sites/batch/check", {
      method: "POST",
      body: JSON.stringify({ ids: list.items.map((s) => s.id) }),
    });
    const after = appDb.db.select().from(resourceSites).all();
    expect(after.filter((r) => r.name === "新站名")).toHaveLength(2);
  });
});
