import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { extractSiteNameFromText, extractSiteIconFromText } from "../src/health/check.js";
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

describe("首次添加自动识别站点名称", () => {
  it("未显式提供名称时按上游页面识别并填入；识别不到回退为 host", async () => {
    let html = "<html><title>首次识别站 - 影视</title></html>";
    const fetchFn: typeof fetch = async () => new Response(html, { status: 200 });
    const { req } = await makeApp(fetchFn);

    const created = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "first.example.com" }),
    });
    expect(created.status).toBe(201);
    expect(((await created.json()) as ResourceSite).name).toBe("首次识别站-影视");

    html = "<html>无标题页面</html>";
    const fallback = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "fallback.example.com", name: "" }),
    });
    expect(fallback.status).toBe(201);
    expect(((await fallback.json()) as ResourceSite).name).toBe("fallback.example.com");
  });

  it("显式提供名称时保持用户填写的名称，不做自动覆盖", async () => {
    const fetchFn: typeof fetch = async () =>
      new Response("<html><title>自动识别名</title></html>", { status: 200 });
    const { req } = await makeApp(fetchFn);

    const created = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "explicit.example.com", name: "自定义名称" }),
    });
    expect(created.status).toBe(201);
    expect(((await created.json()) as ResourceSite).name).toBe("自定义名称");
  });
});

describe("后续检测不替换站点名称", () => {
  it("单站点、批量、全部检测均保留自动识别名与自定义名，健康状态与检测历史不受影响", async () => {
    let title = "上游最新站名";
    const fetchFn: typeof fetch = async () =>
      new Response(`<html><title>${title}</title></html>`, { status: 200 });
    const { req } = await makeApp(fetchFn);
    const createSite = async (host: string, name?: string): Promise<ResourceSite> => {
      const res = await req("/api/resource-sites", {
        method: "POST",
        body: JSON.stringify({ host, ...(name === undefined ? {} : { name }) }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as ResourceSite;
    };
    const recordsOf = async (id: number) =>
      (
        (await (await req(`/api/resource-sites/${id}/health-records`)).json()) as {
          items: Array<{ ok: boolean }>;
        }
      ).items;

    const autoNamed = await createSite("auto.example.com");
    expect(autoNamed.name).toBe("上游最新站名");
    // 后续检测时上游改名，用于验证已有名称不会被重新识别覆盖
    title = "检测时变化的上游站名";
    const custom = await createSite("custom.example.com", "用户自定义名");

    const single = await req(`/api/resource-sites/${autoNamed.id}/check`, { method: "POST" });
    expect(single.status).toBe(200);
    expect((await single.json()) as { name: string; ok: boolean }).toMatchObject({
      name: "上游最新站名",
      ok: true,
    });

    const batch = await req("/api/resource-sites/batch/check", {
      method: "POST",
      body: JSON.stringify({ ids: [autoNamed.id, custom.id] }),
    });
    expect(batch.status).toBe(200);
    const batchBody = (await batch.json()) as {
      checked: number;
      results: Array<{ siteId: number; name: string }>;
    };
    expect(batchBody.checked).toBe(2);
    expect(batchBody.results.find((r) => r.siteId === autoNamed.id)!.name).toBe("上游最新站名");
    expect(batchBody.results.find((r) => r.siteId === custom.id)!.name).toBe("用户自定义名");

    const all = await req("/api/resource-sites/check-all", { method: "POST" });
    expect(all.status).toBe(200);
    const allBody = (await all.json()) as {
      checked: number;
      results: Array<{ siteId: number; name: string }>;
    };
    expect(allBody.checked).toBe(2);
    expect(allBody.results.find((r) => r.siteId === autoNamed.id)!.name).toBe("上游最新站名");
    expect(allBody.results.find((r) => r.siteId === custom.id)!.name).toBe("用户自定义名");

    const items = ((await (await req("/api/resource-sites")).json()) as { items: ResourceSite[] })
      .items;
    expect(items.find((s) => s.id === autoNamed.id)!.name).toBe("上游最新站名");
    expect(items.find((s) => s.id === custom.id)!.name).toBe("用户自定义名");
    expect(items.find((s) => s.id === autoNamed.id)!.healthStatus).toBe("ok");
    expect(items.find((s) => s.id === custom.id)!.healthStatus).toBe("ok");
    expect(items.find((s) => s.id === autoNamed.id)!.iconUrl).toBe(
      "https://auto.example.com/favicon.ico",
    );
    expect(await recordsOf(autoNamed.id)).toHaveLength(3);
    expect(await recordsOf(custom.id)).toHaveLength(2);
  });

  it("检测失败时仍保留名称并写入失败健康状态与历史", async () => {
    const fetchFn: typeof fetch = async () => {
      throw new Error("连接拒绝");
    };
    const { req } = await makeApp(fetchFn);
    const created = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "offline.example.com", name: "离线自定义名" }),
    });
    const site = (await created.json()) as ResourceSite;

    const checked = await req(`/api/resource-sites/${site.id}/check`, { method: "POST" });
    expect(checked.status).toBe(200);
    expect((await checked.json()) as { name: string; ok: boolean }).toMatchObject({
      name: "离线自定义名",
      ok: false,
    });
    const detail = (await (await req(`/api/resource-sites/${site.id}`)).json()) as {
      site: ResourceSite;
    };
    expect(detail.site.name).toBe("离线自定义名");
    expect(detail.site.healthStatus).toBe("failed");
    const records = (
      (await (await req(`/api/resource-sites/${site.id}/health-records`)).json()) as {
        items: Array<{ ok: boolean }>;
      }
    ).items;
    expect(records).toHaveLength(1);
    expect(records[0]!.ok).toBe(false);
  });

  it("名称仅由用户显式编辑变更，之后检测也不再改写", async () => {
    const fetchFn: typeof fetch = async () =>
      new Response("<html><title>上游站名</title></html>", { status: 200 });
    const { req } = await makeApp(fetchFn);
    const created = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "edit.example.com", name: "初始名称" }),
    });
    const site = (await created.json()) as ResourceSite;

    const updated = await req(`/api/resource-sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "手动编辑的名称" }),
    });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as ResourceSite).name).toBe("手动编辑的名称");

    const checked = await req(`/api/resource-sites/${site.id}/check`, { method: "POST" });
    expect(checked.status).toBe(200);
    expect((await checked.json()) as { name: string }).toMatchObject({
      name: "手动编辑的名称",
    });
    const detail = (await (await req(`/api/resource-sites/${site.id}`)).json()) as {
      site: ResourceSite;
    };
    expect(detail.site.name).toBe("手动编辑的名称");
  });
});
