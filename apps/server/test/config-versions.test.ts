import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { planRollback } from "@tvbox-hub/shared";
import type { Site, TvboxRepoConfig } from "@tvbox-hub/shared";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

async function makeApp() {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig });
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
  const addSite = async (body: Record<string, unknown>) => {
    const res = await req("/api/sites", { method: "POST", body: JSON.stringify(body) });
    expect(res.status).toBe(201);
    return (await res.json()) as Site;
  };
  return { req, addSite };
}

interface VersionMeta {
  id: number;
  createdAt: string;
  siteCount: number;
}

describe("planRollback 纯函数", () => {
  it("计算启用/停用/缺失集合", () => {
    const plan = planRollback(
      [
        { id: 1, enabled: false }, // 快照中有 → 启用
        { id: 2, enabled: true }, // 快照中无 → 停用
        { id: 3, enabled: true }, // 快照中有且已启用 → 不动
        { id: 4, enabled: false }, // 快照中无且已停用 → 不动
      ],
      [1, 3, 99], // 99 已不存在
    );
    expect(plan.enableIds).toEqual([1]);
    expect(plan.disableIds).toEqual([2]);
    expect(plan.missingIds).toEqual([99]);
  });
});

describe("配置版本端点", () => {
  let req: (path: string, init?: RequestInit) => Promise<Response>;
  let addSite: (body: Record<string, unknown>) => Promise<Site>;

  beforeAll(async () => {
    ({ req, addSite } = await makeApp());
  });

  it("版本管理端点受登录保护（401 而非公开）", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const app = createApp({ db: appDb, auth: authConfig });
    const res = await app.request("/api/config-versions");
    expect(res.status).toBe(401);
    // repo.json 仍然公开
    expect((await app.request("/api/config/repo.json")).status).toBe(200);
  });

  it("生成版本：快照当前启用站点集合", async () => {
    const a = await addSite({ name: "站点甲", type: 1, url: "https://a.com/api.php/provide/vod" });
    const res = await req("/api/config-versions/generate", { method: "POST" });
    expect(res.status).toBe(200);
    const meta = (await res.json()) as VersionMeta;
    expect(meta.siteCount).toBe(1);

    // 版本内容与当时的动态配置一致
    const detail = (await (await req(`/api/config-versions/${meta.id}`)).json()) as {
      config: TvboxRepoConfig;
    };
    expect(detail.config.sites).toHaveLength(1);
    expect(detail.config.sites[0]!.name).toBe("站点甲");
    expect(detail.config.sites[0]!.key).toBe(`hub_${a.id}`);
  });

  it("版本列表倒序返回元信息", async () => {
    const list = (await (await req("/api/config-versions")).json()) as { items: VersionMeta[] };
    expect(list.items.length).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < list.items.length; i++) {
      expect(list.items[i]!.id < list.items[i - 1]!.id).toBe(true);
    }
  });

  it("回滚恢复启停集合，并自动快照回滚前状态", async () => {
    // 快照：甲启用、乙停用
    const a = await addSite({ name: "甲站", type: 1, url: "https://a.com/api.php/provide/vod" });
    const b = await addSite({
      name: "乙站",
      type: 1,
      url: "https://b.com/api.php/provide/vod",
      enabled: false,
    });
    const snap = (await (
      await req("/api/config-versions/generate", { method: "POST" })
    ).json()) as VersionMeta;

    // 改动当前状态：甲停用、乙启用、新增丙启用
    await req(`/api/sites/${a.id}`, {
      method: "PUT",
      body: JSON.stringify({ enabled: false }),
    });
    await req(`/api/sites/${b.id}`, {
      method: "PUT",
      body: JSON.stringify({ enabled: true }),
    });
    const c = await addSite({ name: "丙站", type: 1, url: "https://c.com/api.php/provide/vod" });

    // 回滚到快照
    const res = await req(`/api/config-versions/${snap.id}/rollback`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      autoSnapshotId: number;
      enabled: number;
      disabled: number;
      missingIds: number[];
    };
    expect(body.enabled).toBe(1); // 甲被重新启用
    expect(body.disabled).toBe(2); // 乙、丙被停用
    expect(body.missingIds).toEqual([]);
    expect(body.autoSnapshotId).toBeGreaterThan(snap.id); // 回滚前自动快照

    // 验证启停状态与快照一致
    const all = (await (await req("/api/sites")).json()) as { items: Site[] };
    const byId = Object.fromEntries(all.items.map((s) => [s.id, s]));
    expect(byId[a.id]!.enabled).toBe(true);
    expect(byId[b.id]!.enabled).toBe(false);
    expect(byId[c.id]!.enabled).toBe(false);

    // 回滚产生的自动快照可再回滚（撤销回滚）
    const undo = await req(`/api/config-versions/${body.autoSnapshotId}/rollback`, {
      method: "POST",
    });
    expect(undo.status).toBe(200);
    const all2 = (await (await req("/api/sites")).json()) as { items: Site[] };
    const byId2 = Object.fromEntries(all2.items.map((s) => [s.id, s]));
    expect(byId2[a.id]!.enabled).toBe(false);
    expect(byId2[b.id]!.enabled).toBe(true);
    expect(byId2[c.id]!.enabled).toBe(true);
  });

  it("快照后被删除的站点记入 missingIds，回滚不报错", async () => {
    const d = await addSite({ name: "待删站", type: 1, url: "https://d.com/api.php/provide/vod" });
    const snap = (await (
      await req("/api/config-versions/generate", { method: "POST" })
    ).json()) as VersionMeta;
    await req(`/api/sites/${d.id}`, { method: "DELETE" });

    const res = await req(`/api/config-versions/${snap.id}/rollback`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { missingIds: number[] };
    expect(body.missingIds).toEqual([d.id]);
  });

  it("不存在的版本返回 404", async () => {
    expect((await req("/api/config-versions/99999")).status).toBe(404);
    expect(
      (await req("/api/config-versions/99999/rollback", { method: "POST" })).status,
    ).toBe(404);
  });
});
