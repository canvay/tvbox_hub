import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import type { ResourceSite, Site } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

let req: (path: string, init?: RequestInit) => Promise<Response>;

beforeAll(async () => {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig });
  const login = await app.request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "secret123" }),
    headers: { "Content-Type": "application/json" },
  });
  const cookie = `${SESSION_COOKIE}=${login.headers.get("set-cookie")!.split(";")[0]!.split("=").slice(1).join("=")}`;
  req = (path, init) =>
    app.request(path, {
      ...init,
      headers: { "Content-Type": "application/json", Cookie: cookie, ...init?.headers },
    });
});

async function createSite(host: string, name: string): Promise<ResourceSite> {
  const res = await req("/api/resource-sites", {
    method: "POST",
    body: JSON.stringify({ host, name }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as ResourceSite;
}

async function createInterface(body: Record<string, unknown>): Promise<Site> {
  const res = await req("/api/sites", { method: "POST", body: JSON.stringify(body) });
  expect(res.status).toBe(201);
  return (await res.json()) as Site;
}

describe("真实站点 CRUD", () => {
  it("host 唯一，name 允许重复", async () => {
    await createSite("unique-a.example.com", "展示名甲");
    const dupHost = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "UNIQUE-A.example.com", name: "另一个名字" }),
    });
    expect(dupHost.status).toBe(409);
    const sameName = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "unique-b.example.com", name: "展示名甲" }),
    });
    expect(sameName.status).toBe(201);
  });

  it("host 统一小写；可编辑、列出接口数", async () => {
    const created = await createSite("Case.Example.COM", "大小写站点");
    expect(created.host).toBe("case.example.com");
    const updated = await req(`/api/resource-sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ remark: "改过的备注" }),
    });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as ResourceSite).remark).toBe("改过的备注");
    const list = (await (await req("/api/resource-sites")).json()) as { items: ResourceSite[] };
    expect(list.items.some((s) => s.id === created.id)).toBe(true);
  });
});

describe("接口与真实站点的关联", () => {
  it("按接口 url 的 host 自动关联站点，并回传站点名", async () => {
    const site = await createSite("auto-link.example.com", "自动关联站");
    const api = await createInterface({
      name: "自动接口",
      type: 1,
      url: "https://AUTO-LINK.example.com/api.php/provide/vod",
    });
    expect(api.siteId).toBe(site.id);
    expect(api.siteName).toBe("自动关联站");
  });

  it("显式 siteId 优先于自动匹配，null 表示不关联", async () => {
    const a = await createSite("manual-a.example.com", "手动站甲");
    const b = await createSite("manual-b.example.com", "手动站乙");
    const api = await createInterface({
      name: "手动接口",
      type: 1,
      url: "https://manual-a.example.com/api.php/provide/vod",
      siteId: b.id,
    });
    expect(api.siteId).toBe(b.id);

    const unlinked = await createInterface({
      name: "不关联接口",
      type: 1,
      url: "https://manual-a.example.com/other.php",
      siteId: null,
    });
    expect(unlinked.siteId).toBeNull();
    expect(unlinked.siteName).toBeNull();
    expect(a.id).not.toBe(b.id);
  });

  it("编辑接口地址后按新 host 重新关联", async () => {
    await createSite("move-from.example.com", "原站");
    const target = await createSite("move-to.example.com", "目标站");
    const api = await createInterface({
      name: "迁移接口",
      type: 1,
      url: "https://move-from.example.com/api.php",
    });
    const res = await req(`/api/sites/${api.id}`, {
      method: "PUT",
      body: JSON.stringify({ url: "https://move-to.example.com/api.php" }),
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as Site;
    expect(updated.siteId).toBe(target.id);
    expect(updated.siteName).toBe("目标站");
  });

  it("删除站点只解除接口关联，接口仍存在", async () => {
    const site = await createSite("delete-me.example.com", "待删站");
    const api = await createInterface({
      name: "保留接口",
      type: 1,
      url: "https://delete-me.example.com/api.php",
    });
    expect(api.siteId).toBe(site.id);
    const del = await req(`/api/resource-sites/${site.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    const list = (await (await req("/api/sites")).json()) as { items: Site[] };
    const still = list.items.find((s) => s.id === api.id);
    expect(still).toBeDefined();
    expect(still!.siteId).toBeNull();
    expect(still!.siteName).toBeNull();
  });

  it("批量删除站点：接口只解除关联，不存在的 id 计入 missing", async () => {
    const a = await createSite("batch-del-a.example.com", "批量甲");
    const b = await createSite("batch-del-b.example.com", "批量乙");
    const api = await createInterface({
      name: "批量保留接口",
      type: 1,
      url: "https://batch-del-a.example.com/api.php",
    });
    expect(api.siteId).toBe(a.id);

    const invalid = await req("/api/resource-sites/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [0] }),
    });
    expect(invalid.status).toBe(400);

    const res = await req("/api/resource-sites/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [a.id, b.id, 999999] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 2, missing: 1 });

    const list = (await (await req("/api/resource-sites")).json()) as { items: ResourceSite[] };
    expect(list.items.some((s) => s.id === a.id || s.id === b.id)).toBe(false);
    const interfaces = (await (await req("/api/sites")).json()) as { items: Site[] };
    expect(interfaces.items.find((s) => s.id === api.id)?.siteId).toBeNull();
  });

  it("默认接口：未设置取最早接口，删除默认接口后自动回退但站点保持原上架状态", async () => {
    const site = await createSite("default.example.com", "默认接口站");
    const first = await createInterface({
      name: "接口甲",
      type: 1,
      url: "https://default.example.com/a.php",
    });
    const second = await createInterface({
      name: "接口乙",
      type: 1,
      url: "https://default.example.com/b.php",
    });
    await req("/api/sites/batch/listing-status", {
      method: "POST",
      body: JSON.stringify({ ids: [first.id, second.id], listingStatus: "listed" }),
    });
    await req(`/api/resource-sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ listingStatus: "listed" }),
    });
    const initial = (await (await req("/api/resource-sites")).json()) as {
      items: ResourceSite[];
    };
    expect(initial.items.find((s) => s.id === site.id)!.defaultInterfaceId).toBe(first.id);

    const set = await req(`/api/resource-sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ defaultInterfaceId: second.id }),
    });
    expect(set.status).toBe(200);
    expect(((await set.json()) as ResourceSite).defaultInterfaceId).toBe(second.id);

    const del = await req(`/api/sites/${second.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    expect((await del.json()) as unknown).toEqual({
      ok: true,
      defaultBoundSites: [{ id: site.id, name: "默认接口站" }],
    });
    const after = (await (await req("/api/resource-sites")).json()) as {
      items: ResourceSite[];
    };
    const updated = after.items.find((s) => s.id === site.id)!;
    expect(updated.defaultInterfaceId).toBe(first.id);
    expect(updated.listingStatus).toBe("listed");
  });

  it("#187 场景一：只有已上架接口才能设为站点默认接口", async () => {
    const site = await createSite("default-listed.example.com", "默认上架校验站");
    const unlisted = await createInterface({
      name: "未上架默认候选",
      type: 1,
      url: "https://default-listed.example.com/unlisted.php",
    });
    const listed = await createInterface({
      name: "已上架默认候选",
      type: 1,
      url: "https://default-listed.example.com/listed.php",
    });
    const batch = await req("/api/sites/batch/listing-status", {
      method: "POST",
      body: JSON.stringify({ ids: [listed.id], listingStatus: "listed" }),
    });
    expect(batch.status).toBe(200);

    const rejected = await req(`/api/resource-sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ defaultInterfaceId: unlisted.id }),
    });
    expect(rejected.status).toBe(400);
    expect(((await rejected.json()) as { error: string }).error).toContain("未上架");

    const accepted = await req(`/api/resource-sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ defaultInterfaceId: listed.id }),
    });
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as ResourceSite).defaultInterfaceId).toBe(listed.id);
  });

  it("#187 场景二：删除默认接口不自动下架站点，响应返回已绑定站点默认的受影响站点", async () => {
    const site = await createSite("cascade.example.com", "删除联动站");
    expect(
      (
        await req(`/api/resource-sites/${site.id}`, {
          method: "PUT",
          body: JSON.stringify({ listingStatus: "listed" }),
        })
      ).status,
    ).toBe(200);
    const first = await createInterface({
      name: "联动接口甲",
      type: 1,
      url: "https://cascade.example.com/a.php",
    });
    const second = await createInterface({
      name: "联动接口乙",
      type: 1,
      url: "https://cascade.example.com/b.php",
    });
    const listed = await req("/api/sites/batch/listing-status", {
      method: "POST",
      body: JSON.stringify({ ids: [first.id, second.id], listingStatus: "listed" }),
    });
    expect(listed.status).toBe(200);
    expect(
      (
        await req(`/api/resource-sites/${site.id}`, {
          method: "PUT",
          body: JSON.stringify({ defaultInterfaceId: second.id }),
        })
      ).status,
    ).toBe(200);

    // 删除非默认接口：站点保持上架，不返回受影响站点
    const delNonDefault = await req(`/api/sites/${first.id}`, { method: "DELETE" });
    expect(delNonDefault.status).toBe(200);
    expect((await delNonDefault.json()) as unknown).toEqual({
      ok: true,
      defaultBoundSites: [],
    });
    const stillListed = (await (await req(`/api/resource-sites/${site.id}`)).json()) as {
      site: ResourceSite;
    };
    expect(stillListed.site.listingStatus).toBe("listed");

    // 删除默认接口：站点保持上架，响应返回已绑定站点默认的受影响站点
    const delDefault = await req(`/api/sites/${second.id}`, { method: "DELETE" });
    expect(delDefault.status).toBe(200);
    expect((await delDefault.json()) as unknown).toEqual({
      ok: true,
      defaultBoundSites: [{ id: site.id, name: "删除联动站" }],
    });
    const afterDefaultDelete = (await (await req(`/api/resource-sites/${site.id}`)).json()) as {
      site: ResourceSite;
    };
    expect(afterDefaultDelete.site.listingStatus).toBe("listed");

    // 仅解除关联不涉及默认绑定提示，站点保持上架
    const third = await createInterface({
      name: "联动接口丙",
      type: 1,
      url: "https://cascade.example.com/c.php",
    });
    await req("/api/sites/batch/listing-status", {
      method: "POST",
      body: JSON.stringify({ ids: [third.id], listingStatus: "listed" }),
    });
    await req(`/api/resource-sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ defaultInterfaceId: third.id }),
    });
    const unlinked = await req(`/api/sites/${third.id}`, {
      method: "PUT",
      body: JSON.stringify({ siteId: null }),
    });
    expect(unlinked.status).toBe(200);
    const afterUnlink = (await (await req(`/api/resource-sites/${site.id}`)).json()) as {
      site: ResourceSite;
    };
    expect(afterUnlink.site.listingStatus).toBe("listed");
  });

  it("#187 场景二：批量删除默认接口不改变站点上架状态，响应返回受影响站点", async () => {
    const a = await createSite("cascade-batch-a.example.com", "批删联动甲");
    const b = await createSite("cascade-batch-b.example.com", "批删联动乙");
    for (const [site, tag] of [
      [a, "a"],
      [b, "b"],
    ] as const) {
      await req(`/api/resource-sites/${site.id}`, {
        method: "PUT",
        body: JSON.stringify({ listingStatus: "listed" }),
      });
      const api = await createInterface({
        name: `批删默认${tag}`,
        type: 1,
        url: `https://${site.host}/${tag}.php`,
      });
      await req("/api/sites/batch/listing-status", {
        method: "POST",
        body: JSON.stringify({ ids: [api.id], listingStatus: "listed" }),
      });
      await req(`/api/resource-sites/${site.id}`, {
        method: "PUT",
        body: JSON.stringify({ defaultInterfaceId: api.id }),
      });
    }
    const apis = ((await (await req("/api/sites")).json()) as { items: Site[] }).items.filter(
      (item) => item.name.startsWith("批删默认"),
    );
    expect(apis).toHaveLength(2);

    const res = await req("/api/sites/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: apis.map((item) => item.id) }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      deleted: number;
      missing: number;
      defaultBoundSites: Array<{ id: number; name: string }>;
    };
    expect(body.deleted).toBe(2);
    expect(body.missing).toBe(0);
    expect(body.defaultBoundSites).toEqual(
      expect.arrayContaining([
        { id: a.id, name: "批删联动甲" },
        { id: b.id, name: "批删联动乙" },
      ]),
    );
    for (const site of [a, b]) {
      const after = (await (await req(`/api/resource-sites/${site.id}`)).json()) as {
        site: ResourceSite;
      };
      expect(after.site.listingStatus).toBe("listed");
    }
  });

  it("#187 场景三：单条与批量下架默认接口均不自动下架站点", async () => {
    const site = await createSite("delist-default.example.com", "默认下架联动站");
    await req(`/api/resource-sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ listingStatus: "listed" }),
    });
    const first = await createInterface({
      name: "默认下架接口甲",
      type: 1,
      url: "https://delist-default.example.com/a.php",
    });
    const second = await createInterface({
      name: "默认下架接口乙",
      type: 1,
      url: "https://delist-default.example.com/b.php",
    });
    await req("/api/sites/batch/listing-status", {
      method: "POST",
      body: JSON.stringify({ ids: [first.id, second.id], listingStatus: "listed" }),
    });
    await req(`/api/resource-sites/${site.id}`, {
      method: "PUT",
      body: JSON.stringify({ defaultInterfaceId: second.id }),
    });

    const delist = await req(`/api/sites/${second.id}`, {
      method: "PUT",
      body: JSON.stringify({ listingStatus: "unlisted" }),
    });
    expect(delist.status).toBe(200);
    const after = (await (await req(`/api/resource-sites/${site.id}`)).json()) as {
      site: ResourceSite;
    };
    expect(after.site.listingStatus).toBe("listed");
    expect(after.site.defaultInterfaceId).toBe(second.id);

    // 批量下架默认接口同样保持站点上架
    const batchDelist = await req("/api/sites/batch/listing-status", {
      method: "POST",
      body: JSON.stringify({ ids: [second.id], listingStatus: "unlisted" }),
    });
    expect(batchDelist.status).toBe(200);
    const afterBatch = (await (await req(`/api/resource-sites/${site.id}`)).json()) as {
      site: ResourceSite;
    };
    expect(afterBatch.site.listingStatus).toBe("listed");
  });

  it("不存在的 siteId 返回 400", async () => {
    const res = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "坏关联",
        type: 1,
        url: "https://missing.example.com/api.php",
        siteId: 999999,
      }),
    });
    expect(res.status).toBe(400);
  });
});

describe("站点详情", () => {
  it("GET /:id 返回站点与其下接口列表；不存在返回 404", async () => {
    const site = await createSite("detail.example.com", "详情站");
    await createInterface({
      name: "详情接口甲",
      type: 1,
      url: "https://detail.example.com/api.php/provide/vod",
      siteId: site.id,
    });
    await createInterface({ name: "未关联接口", type: 1, url: "https://other.example.com/api" });

    const res = await req(`/api/resource-sites/${site.id}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      site: ResourceSite;
      interfaces: Site[];
    };
    expect(body.site.name).toBe("详情站");
    expect(body.interfaces).toHaveLength(1);
    expect(body.interfaces[0]!.name).toBe("详情接口甲");
    expect(body.interfaces[0]!.siteName).toBe("详情站");

    expect((await req("/api/resource-sites/999999")).status).toBe(404);
  });
});
