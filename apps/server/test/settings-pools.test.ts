import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import type { SettingsPoolsResponse, TvboxRepoConfig } from "@tvbox-hub/shared";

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
  const rawApp = (path: string, init?: RequestInit) => app.request(path, init);
  const overview = async () => (await (await req("/api/settings-pools")).json()) as SettingsPoolsResponse;
  const createProfile = async (slug: string) => {
    const res = await req("/api/profiles", {
      method: "POST",
      body: JSON.stringify({ name: `方案-${slug}`, slug }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: number };
  };
  return { req, rawApp, overview, createProfile };
}

describe("设置项池鉴权", () => {
  it("三池全部端点未登录 401", async () => {
    const { rawApp } = await makeApp();
    expect((await rawApp("/api/settings-pools")).status).toBe(401);
    expect(
      (await rawApp("/api/settings-pools/flags", {
        method: "POST",
        body: JSON.stringify({ value: "x" }),
      })).status,
    ).toBe(401);
    expect(
      (await rawApp("/api/settings-pools/wallpapers", {
        method: "POST",
        body: JSON.stringify({ name: "x", url: "https://x.com/a.jpg" }),
      })).status,
    ).toBe(401);
    expect(
      (await rawApp("/api/settings-pools/spider-jars", {
        method: "POST",
        body: JSON.stringify({ name: "x", url: "https://x.com/a.jar" }),
      })).status,
    ).toBe(401);
  });
});

describe("flags 池 CRUD 与引用清理", () => {
  it("列表带引用方案；新建去重；改名；删除后方案侧自动清空", async () => {
    const { req, overview, createProfile } = await makeApp();

    // 迁移种子：四个 flags，默认方案全部引用
    const initial = await overview();
    expect(initial.flags.map((f) => f.value)).toEqual(["youku", "qq", "iqiyi", "m3u8"]);
    expect(initial.flags.every((f) => f.profiles.some((p) => p.name === "默认方案"))).toBe(true);

    // 新建
    const created = await req("/api/settings-pools/flags", {
      method: "POST",
      body: JSON.stringify({ value: "custom" }),
    });
    expect(created.status).toBe(201);
    const flag = (await created.json()) as { id: number; value: string };
    expect(flag.value).toBe("custom");

    // 去重 / 非法值
    const dupe = await req("/api/settings-pools/flags", {
      method: "POST",
      body: JSON.stringify({ value: "custom" }),
    });
    expect(dupe.status).toBe(409);
    for (const value of ["", "  ", "a b", "x".repeat(51)]) {
      expect(
        (
          await req("/api/settings-pools/flags", {
            method: "POST",
            body: JSON.stringify({ value }),
          })
        ).status,
        JSON.stringify(value),
      ).toBe(400);
    }

    // 新建方案引用该 flag
    const profile = await createProfile("pool-test");
    await req(`/api/profiles/${profile.id}`, {
      method: "PUT",
      body: JSON.stringify({ flagValues: ["custom"] }),
    });
    const withRef = await overview();
    expect(withRef.flags.find((f) => f.id === flag.id)!.profiles.map((p) => p.id)).toEqual([
      profile.id,
    ]);

    // 改名后，方案输出跟随池 value（成员关系按 id，不按字符串）
    const renamed = await req(`/api/settings-pools/flags/${flag.id}`, {
      method: "PUT",
      body: JSON.stringify({ value: "renamed" }),
    });
    expect(renamed.status).toBe(200);
    const cfg = (await (
      await req("/api/config/p/pool-test.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg.flags).toEqual(["renamed"]);

    // 改名撞已有 value → 409
    const dupeRename = await req(`/api/settings-pools/flags/${flag.id}`, {
      method: "PUT",
      body: JSON.stringify({ value: "youku" }),
    });
    expect(dupeRename.status).toBe(409);

    // 删除被引用 flag：方案侧引用自动清空（外键级联），输出不再包含
    const del = await req(`/api/settings-pools/flags/${flag.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    expect((await overview()).flags.some((f) => f.id === flag.id)).toBe(false);
    const members = (await (
      await req(`/api/profiles/${profile.id}/members`)
    ).json()) as { flagValues: string[] };
    expect(members.flagValues).toEqual([]);
    const cfg2 = (await (
      await req("/api/config/p/pool-test.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg2.flags).toEqual([]);
  });

  it("更新/删除不存在的 flag → 404", async () => {
    const { req } = await makeApp();
    expect(
      (await req("/api/settings-pools/flags/999", {
        method: "PUT",
        body: JSON.stringify({ value: "x" }),
      })).status,
    ).toBe(404);
    expect((await req("/api/settings-pools/flags/999", { method: "DELETE" })).status).toBe(404);
  });
});

describe("wallpapers 池 CRUD 与引用清理", () => {
  it("新建/改名/被方案引用后删除，方案回退为不设置", async () => {
    const { req, overview, createProfile } = await makeApp();
    const created = await req("/api/settings-pools/wallpapers", {
      method: "POST",
      body: JSON.stringify({ name: "深色壁纸", url: "https://img.example.com/dark.jpg" }),
    });
    expect(created.status).toBe(201);
    const wp = (await created.json()) as { id: number };

    // 校验：名称/地址非空，地址必须 http(s)
    for (const body of [
      { name: "", url: "https://img.example.com/a.jpg" },
      { name: "x", url: "" },
      { name: "x", url: "ftp://img.example.com/a.jpg" },
      { name: "x", url: "not-a-url" },
    ]) {
      expect(
        (
          await req("/api/settings-pools/wallpapers", {
            method: "POST",
            body: JSON.stringify(body),
          })
        ).status,
        JSON.stringify(body),
      ).toBe(400);
    }

    // 改名
    const put = await req(`/api/settings-pools/wallpapers/${wp.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "夜色壁纸", url: "https://img.example.com/night.jpg" }),
    });
    expect(put.status).toBe(200);
    expect(((await put.json()) as { name: string }).name).toBe("夜色壁纸");

    // 方案引用 → 输出壁纸地址
    const profile = await createProfile("wp-test");
    await req(`/api/profiles/${profile.id}`, {
      method: "PUT",
      body: JSON.stringify({ wallpaperId: wp.id }),
    });
    const cfg = (await (
      await req("/api/config/p/wp-test.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg.wallpaper).toBe("https://img.example.com/night.jpg");
    expect(
      (await overview()).wallpapers.find((w) => w.id === wp.id)!.profiles.map((p) => p.id),
    ).toEqual([profile.id]);

    // 删除被引用壁纸 → 方案 wallpaperId 置 null，输出不再有 wallpaper 字段
    expect(
      (await req(`/api/settings-pools/wallpapers/${wp.id}`, { method: "DELETE" })).status,
    ).toBe(200);
    const profilesRes = (await (await req("/api/profiles")).json()) as {
      items: Array<{ id: number; wallpaperId: number | null }>;
    };
    expect(profilesRes.items.find((p) => p.id === profile.id)!.wallpaperId).toBeNull();
    const cfg2 = (await (
      await req("/api/config/p/wp-test.json")
    ).json()) as TvboxRepoConfig;
    expect("wallpaper" in cfg2).toBe(false);

    // 更新/删除不存在 → 404
    expect(
      (await req("/api/settings-pools/wallpapers/999", {
        method: "PUT",
        body: JSON.stringify({ name: "x", url: "https://x.com/a.jpg" }),
      })).status,
    ).toBe(404);
    expect((await req("/api/settings-pools/wallpapers/999", { method: "DELETE" })).status).toBe(404);
  });
});

describe("spider_jars 池 CRUD 与引用清理", () => {
  it("新建/改名/被方案引用后删除，方案 spider 回退为空", async () => {
    const { req, overview, createProfile } = await makeApp();
    const created = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({
        name: "社区 jar",
        url: "https://jar.example.com/spider.jar;md5;abc123",
      }),
    });
    expect(created.status).toBe(201);
    const jar = (await created.json()) as { id: number };

    const put = await req(`/api/settings-pools/spider-jars/${jar.id}`, {
      method: "PUT",
      body: JSON.stringify({
        name: "社区 jar v2",
        url: "https://jar.example.com/spider2.jar",
      }),
    });
    expect(put.status).toBe(200);

    const profile = await createProfile("jar-test");
    await req(`/api/profiles/${profile.id}`, {
      method: "PUT",
      body: JSON.stringify({ spiderId: jar.id }),
    });
    const cfg = (await (
      await req("/api/config/p/jar-test.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg.spider).toBe("https://jar.example.com/spider2.jar");
    expect(
      (await overview()).spiderJars.find((j) => j.id === jar.id)!.profiles.map((p) => p.id),
    ).toEqual([profile.id]);

    expect(
      (await req(`/api/settings-pools/spider-jars/${jar.id}`, { method: "DELETE" })).status,
    ).toBe(200);
    const cfg2 = (await (
      await req("/api/config/p/jar-test.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg2.spider).toBe("");
    expect((await overview()).spiderJars.some((j) => j.id === jar.id)).toBe(false);
  });
});
