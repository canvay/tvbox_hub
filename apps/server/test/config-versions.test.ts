import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { planRollback } from "@tvbox-hub/shared";
import { setDefaultMembers } from "../src/profiles/membership.js";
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
  return { req, addSite, appDb };
}

interface VersionMeta {
  id: number;
  createdAt: string;
  siteCount: number;
}

describe("planRollback 纯函数", () => {
  it("计算加入/移出/缺失集合", () => {
    const plan = planRollback(
      [1, 2, 3, 4], // 当前存在的站点
      [3, 4], // 当前默认方案成员
      [1, 3, 99], // 快照成员（99 已删除）
    );
    expect(plan.addIds).toEqual([1]); // 快照中有、站点存在、当前非成员
    expect(plan.removeIds).toEqual([4]); // 当前成员、快照中无
    expect(plan.missingIds).toEqual([99]);
  });
});

describe("配置版本端点（仅默认方案）", () => {
  let req: (path: string, init?: RequestInit) => Promise<Response>;
  let addSite: (body: Record<string, unknown>) => Promise<Site>;
  let appDb: ReturnType<typeof createDb>;

  beforeAll(async () => {
    ({ req, addSite, appDb } = await makeApp());
  });

  it("版本管理端点受登录保护（401 而非公开）", async () => {
    const appDb2 = createDb(":memory:");
    migrateDb(appDb2);
    const app = createApp({ db: appDb2, auth: authConfig });
    const res = await app.request("/api/config-versions");
    expect(res.status).toBe(401);
    // repo.json 仍然公开
    expect((await app.request("/api/config/repo.json")).status).toBe(200);
  });

  it("生成版本：快照当前默认方案成员集合", async () => {
    const a = await addSite({ name: "站点甲", type: 1, url: "https://a.com/api.php/provide/vod" });
    await setDefaultMembers(appDb.db, { siteIds: [a.id], channelIds: [], parseIds: [] });

    const res = await req("/api/config-versions/generate", { method: "POST" });
    expect(res.status).toBe(200);
    const meta = (await res.json()) as VersionMeta;
    expect(meta.siteCount).toBe(1);

    // 版本内容与当前的动态配置一致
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

  it("回滚恢复默认方案成员集合，并自动快照回滚前状态", async () => {
    // 快照：甲是成员、乙不是
    const a = await addSite({ name: "甲站", type: 1, url: "https://a.com/api.php/provide/vod" });
    const b = await addSite({ name: "乙站", type: 1, url: "https://b.com/api.php/provide/vod" });
    await setDefaultMembers(appDb.db, { siteIds: [a.id], channelIds: [], parseIds: [] });
    const snap = (await (
      await req("/api/config-versions/generate", { method: "POST" })
    ).json()) as VersionMeta;

    // 改动成员：移出甲、加入乙，并新增丙为成员
    const c = await addSite({ name: "丙站", type: 1, url: "https://c.com/api.php/provide/vod" });
    await setDefaultMembers(appDb.db, { siteIds: [b.id, c.id], channelIds: [], parseIds: [] });

    // 回滚到快照
    const res = await req(`/api/config-versions/${snap.id}/rollback`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      autoSnapshotId: number;
      enabled: number;
      disabled: number;
      missingIds: number[];
    };
    expect(body.enabled).toBe(1); // 甲重新成为成员
    expect(body.disabled).toBe(2); // 乙、丙被移出
    expect(body.missingIds).toEqual([]);
    expect(body.autoSnapshotId).toBeGreaterThan(snap.id); // 回滚前自动快照

    // 验证成员集合与快照一致
    const members = (await (await req("/api/profiles/default/members")).json()) as {
      siteIds: number[];
    };
    expect(members.siteIds).toEqual([a.id]);

    // 回滚产生的自动快照可再回滚（撤销回滚）
    const undo = await req(`/api/config-versions/${body.autoSnapshotId}/rollback`, {
      method: "POST",
    });
    expect(undo.status).toBe(200);
    const members2 = (await (await req("/api/profiles/default/members")).json()) as {
      siteIds: number[];
    };
    expect(members2.siteIds.sort()).toEqual([b.id, c.id].sort());
  });

  it("快照后被删除的站点记入 missingIds，回滚不报错", async () => {
    const d = await addSite({ name: "待删站", type: 1, url: "https://d.com/api.php/provide/vod" });
    await setDefaultMembers(appDb.db, { siteIds: [d.id], channelIds: [], parseIds: [] });
    const snap = (await (
      await req("/api/config-versions/generate", { method: "POST" })
    ).json()) as VersionMeta;
    await req(`/api/sites/${d.id}`, { method: "DELETE" });

    const res = await req(`/api/config-versions/${snap.id}/rollback`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { missingIds: number[] };
    expect(body.missingIds).toEqual([d.id]);
  });

  it("版本上限：超过 10 个时自动挤出最旧的", async () => {
    const { req } = await makeApp();
    const ids: number[] = [];
    for (let i = 0; i < 12; i++) {
      const meta = (await (
        await req("/api/config-versions/generate", { method: "POST" })
      ).json()) as VersionMeta;
      ids.push(meta.id);
    }

    const list = (await (await req("/api/config-versions")).json()) as { items: VersionMeta[] };
    expect(list.items).toHaveLength(10);
    expect(list.items.map((v) => v.id)).toEqual(ids.slice(-10).reverse());

    // 最旧的两个已被挤出（详情与回滚一并 404）
    expect((await req(`/api/config-versions/${ids[0]}`)).status).toBe(404);
    expect(
      (await req(`/api/config-versions/${ids[0]}/rollback`, { method: "POST" })).status,
    ).toBe(404);
    expect((await req(`/api/config-versions/${ids[2]}`)).status).toBe(200);
  });

  it("不存在的版本返回 404", async () => {
    expect((await req("/api/config-versions/99999")).status).toBe(404);
    expect(
      (await req("/api/config-versions/99999/rollback", { method: "POST" })).status,
    ).toBe(404);
  });
});
