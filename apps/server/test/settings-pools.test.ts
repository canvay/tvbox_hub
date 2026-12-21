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
  const overview = async () =>
    (await (await req("/api/settings-pools")).json()) as SettingsPoolsResponse;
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
      (
        await rawApp("/api/settings-pools/flags", {
          method: "POST",
          body: JSON.stringify({ value: "x" }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await rawApp("/api/settings-pools/wallpapers", {
          method: "POST",
          body: JSON.stringify({ name: "x", url: "https://x.com/a.jpg" }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await rawApp("/api/settings-pools/spider-jars", {
          method: "POST",
          body: JSON.stringify({ name: "x", url: "https://x.com/a.jar" }),
        })
      ).status,
    ).toBe(401);
    expect((await rawApp("/api/settings-pools/spider-jars/1/interfaces")).status).toBe(401);
    expect(
      (await rawApp("/api/settings-pools/spider-jars/1/check", { method: "POST" })).status,
    ).toBe(401);
    expect(
      (
        await rawApp("/api/settings-pools/spider-jars/batch/check", {
          method: "POST",
          body: JSON.stringify({ ids: [1] }),
          headers: { "Content-Type": "application/json" },
        })
      ).status,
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
    const cfg = (await (await req("/api/config/p/pool-test.json")).json()) as TvboxRepoConfig;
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
    const members = (await (await req(`/api/profiles/${profile.id}/members`)).json()) as {
      flagValues: string[];
    };
    expect(members.flagValues).toEqual([]);
    const cfg2 = (await (await req("/api/config/p/pool-test.json")).json()) as TvboxRepoConfig;
    expect(cfg2.flags).toEqual([]);
  });

  it("更新/删除不存在的 flag → 404", async () => {
    const { req } = await makeApp();
    expect(
      (
        await req("/api/settings-pools/flags/999", {
          method: "PUT",
          body: JSON.stringify({ value: "x" }),
        })
      ).status,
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
    const cfg = (await (await req("/api/config/p/wp-test.json")).json()) as TvboxRepoConfig;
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
    const cfg2 = (await (await req("/api/config/p/wp-test.json")).json()) as TvboxRepoConfig;
    expect("wallpaper" in cfg2).toBe(false);

    // 更新/删除不存在 → 404
    expect(
      (
        await req("/api/settings-pools/wallpapers/999", {
          method: "PUT",
          body: JSON.stringify({ name: "x", url: "https://x.com/a.jpg" }),
        })
      ).status,
    ).toBe(404);
    expect((await req("/api/settings-pools/wallpapers/999", { method: "DELETE" })).status).toBe(
      404,
    );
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
    const cfg = (await (await req("/api/config/p/jar-test.json")).json()) as TvboxRepoConfig;
    expect(cfg.spider).toBe("https://jar.example.com/spider2.jar");
    expect(
      (await overview()).spiderJars.find((j) => j.id === jar.id)!.profiles.map((p) => p.id),
    ).toEqual([profile.id]);

    expect(
      (await req(`/api/settings-pools/spider-jars/${jar.id}`, { method: "DELETE" })).status,
    ).toBe(200);
    const cfg2 = (await (await req("/api/config/p/jar-test.json")).json()) as TvboxRepoConfig;
    expect(cfg2.spider).toBe("");
    expect((await overview()).spiderJars.some((j) => j.id === jar.id)).toBe(false);
  });

  it("带 ;md5; 后缀的地址拆出独立 md5、输出回拼、干净地址去重、接口数量统计", async () => {
    const { req, overview, createProfile } = await makeApp();
    const md5 = "0123456789abcdef0123456789abcdef";
    const fullUrl = `https://jar.example.com/demo.jar;md5;${md5}`;
    const created = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "带校验 jar", url: fullUrl }),
    });
    expect(created.status).toBe(201);
    const jar = (await created.json()) as { id: number; url: string; md5: string | null };
    expect(jar.url).toBe("https://jar.example.com/demo.jar");
    expect(jar.md5).toBe(md5);
    expect((await overview()).spiderJars.find((j) => j.id === jar.id)!.interfaceCount).toBe(0);

    // 一条自带同名 jar 的 Java 接口 → 接口数量 +1
    const siteRes = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "Java 站",
        type: 3,
        url: "csp_Demo",
        spiderType: "java",
        jarId: jar.id,
      }),
    });
    expect(siteRes.status).toBe(201);
    expect((await overview()).spiderJars.find((j) => j.id === jar.id)!.interfaceCount).toBe(1);

    // 干净地址重复 → 409
    const dupe = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "重复包", url: jar.url }),
    });
    expect(dupe.status).toBe(409);

    // 方案选中该包 → 输出顶层 spider 回拼后缀
    const profile = await createProfile("jar-md5-test");
    await req(`/api/profiles/${profile.id}`, {
      method: "PUT",
      body: JSON.stringify({ spiderId: jar.id }),
    });
    const cfg = (await (await req("/api/config/p/jar-md5-test.json")).json()) as TvboxRepoConfig;
    expect(cfg.spider).toBe(fullUrl);
  });

  it("删除 Jar 包解除 Java 接口绑定；方案引用时回退到全局 spider，接口输出 jar 为空", async () => {
    const { req, overview } = await makeApp();
    const profileRes = await req("/api/profiles", {
      method: "POST",
      body: JSON.stringify({ name: "回退方案", slug: "fallback-test" }),
    });
    const profile = (await profileRes.json()) as { id: number };

    const globalRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "全局包", url: "https://jar.example.com/global.jar" }),
    });
    const globalJar = (await globalRes.json()) as { id: number };
    const siteJarRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "接口包", url: "https://jar.example.com/site.jar" }),
    });
    const siteJar = (await siteJarRes.json()) as { id: number };
    await req(`/api/profiles/${profile.id}`, {
      method: "PUT",
      body: JSON.stringify({ spiderId: globalJar.id }),
    });

    const siteRes = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "回退 Java 站",
        type: 3,
        url: "csp_FALLBACK",
        spiderType: "java",
        jarId: siteJar.id,
      }),
    });
    const site = (await siteRes.json()) as { id: number };
    await req(`/api/profiles/${profile.id}/members`, {
      method: "PUT",
      body: JSON.stringify({ siteIds: [site.id], channelIds: [], parseIds: [] }),
    });

    const before = (await (
      await req("/api/config/p/fallback-test.json")
    ).json()) as TvboxRepoConfig;
    expect(before.sites[0]!.jar).toBe("https://jar.example.com/site.jar");
    expect(before.spider).toBe("https://jar.example.com/global.jar");

    // 删除接口绑定的包：外键置 null，接口输出 jar 变为空（客户端回退到全局 spider）
    expect(
      (await req(`/api/settings-pools/spider-jars/${siteJar.id}`, { method: "DELETE" })).status,
    ).toBe(200);
    const sites = (await (await req("/api/sites")).json()) as {
      items: Array<{ id: number; jarId: number | null }>;
    };
    expect(sites.items.find((s) => s.id === site.id)!.jarId).toBeNull();
    const after = (await (await req("/api/config/p/fallback-test.json")).json()) as TvboxRepoConfig;
    expect(after.sites[0]!.jar == null || after.sites[0]!.jar === "").toBe(true);
    expect(after.spider).toBe("https://jar.example.com/global.jar");
    expect((await overview()).spiderJars.find((j) => j.id === globalJar.id)!.interfaceCount).toBe(
      0,
    );
  });

  it("查询某 Jar 包绑定的 Java 接口列表：只返回 java 且已绑定的站点接口", async () => {
    const { req } = await makeApp();
    const jarRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "目标包", url: "https://jar.example.com/combo.jar" }),
    });
    const jar = (await jarRes.json()) as { id: number };
    const otherRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "其它包", url: "https://jar.example.com/other.jar" }),
    });
    const other = (await otherRes.json()) as { id: number };

    // 目标包绑定两条 java 接口 + 一条非 java 接口；其它包绑定一条 java 接口
    await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ name: "组合接口甲", type: 3, url: "csp_A", jarId: jar.id }),
    });
    await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ name: "组合接口乙", type: 3, url: "csp_B", jarId: jar.id }),
    });
    await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "普通站",
        type: 1,
        url: "https://x.example.com/api",
        jarId: jar.id,
      }),
    });
    await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ name: "其它接口", type: 3, url: "csp_C", jarId: other.id }),
    });

    const res = await req(`/api/settings-pools/spider-jars/${jar.id}/interfaces`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: Array<{ name: string; url: string }> };
    expect(body.items.map((i) => i.name).sort()).toEqual(["组合接口乙", "组合接口甲"]);
    expect(body.items.every((i) => i.url.startsWith("csp_"))).toBe(true);

    expect((await req("/api/settings-pools/spider-jars/99999/interfaces")).status).toBe(404);
  });

  it("Java 接口绑定 Jar 与方案顶层 spider 同包时，输出省略接口 jar；异包时保留", async () => {
    const { req, createProfile } = await makeApp();
    const topRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "顶层包", url: "https://jar.example.com/top.jar;md5;aaa" }),
    });
    const top = (await topRes.json()) as { id: number };
    const otherRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "另包", url: "https://jar.example.com/other.jar" }),
    });
    const other = (await otherRes.json()) as { id: number };

    const profile = await createProfile("top-spider-test");
    await req(`/api/profiles/${profile.id}`, {
      method: "PUT",
      body: JSON.stringify({ spiderId: top.id }),
    });
    // 甲绑定顶层包 → 输出省略 jar；乙绑定另一个包 → 保留各自 jar
    const a = (await (
      await req("/api/sites", {
        method: "POST",
        body: JSON.stringify({
          name: "同包接口",
          type: 3,
          url: "csp_TOP",
          spiderType: "java",
          jarId: top.id,
        }),
      })
    ).json()) as { id: number };
    await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "异包接口",
        type: 3,
        url: "csp_OTHER",
        spiderType: "java",
        jarId: other.id,
      }),
    });
    await req(`/api/profiles/${profile.id}/members`, {
      method: "PUT",
      body: JSON.stringify({ siteIds: [a.id], channelIds: [], parseIds: [] }),
    });
    const cfgA = (await (
      await req("/api/config/p/top-spider-test.json")
    ).json()) as TvboxRepoConfig;
    expect(cfgA.spider).toBe("https://jar.example.com/top.jar;md5;aaa");
    expect(cfgA.sites[0]).not.toHaveProperty("jar");

    // 成员换成异包接口，接口 jar 应保留（全局 spider 仍是顶层包）
    const b = (await (await req("/api/sites")).json()) as {
      items: Array<{ id: number; name: string }>;
    };
    const otherId = b.items.find((s) => s.name === "异包接口")!.id;
    await req(`/api/profiles/${profile.id}/members`, {
      method: "PUT",
      body: JSON.stringify({ siteIds: [otherId], channelIds: [], parseIds: [] }),
    });
    const cfgB = (await (
      await req("/api/config/p/top-spider-test.json")
    ).json()) as TvboxRepoConfig;
    expect(cfgB.sites[0]!.jar).toBe("https://jar.example.com/other.jar");
  });

  it("批量删除爬虫包：解除方案与接口引用，返回删除数与不存在数", async () => {
    const { req, overview, createProfile } = await makeApp();
    const mkJar = async (name: string, file: string) => {
      const res = await req("/api/settings-pools/spider-jars", {
        method: "POST",
        body: JSON.stringify({ name, url: `https://jar.example.com/${file}` }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as { id: number };
    };
    const jarA = await mkJar("批量甲", "batch-a.jar");
    const jarB = await mkJar("批量乙", "batch-b.jar");
    const jarC = await mkJar("保留丙", "batch-c.jar");

    const profile = await createProfile("batch-jar-test");
    await req(`/api/profiles/${profile.id}`, {
      method: "PUT",
      body: JSON.stringify({ spiderId: jarA.id }),
    });
    const siteRes = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({
        name: "批量绑定接口",
        type: 3,
        url: "csp_BATCH",
        spiderType: "java",
        jarId: jarB.id,
      }),
    });
    const site = (await siteRes.json()) as { id: number };

    const res = await req("/api/settings-pools/spider-jars/batch/delete", {
      method: "POST",
      body: JSON.stringify({ ids: [jarA.id, jarB.id, 99999] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 2, missing: 1 });

    const left = (await overview()).spiderJars;
    expect(left.map((j) => j.id)).toEqual([jarC.id]);
    const sites = (await (await req("/api/sites")).json()) as {
      items: Array<{ id: number; jarId: number | null }>;
    };
    expect(sites.items.find((s) => s.id === site.id)!.jarId).toBeNull();
    const cfg = (await (await req("/api/config/p/batch-jar-test.json")).json()) as TvboxRepoConfig;
    expect(cfg.spider).toBe("");

    expect(
      (
        await req("/api/settings-pools/spider-jars/batch/delete", {
          method: "POST",
          body: JSON.stringify({ ids: ["x"] }),
        })
      ).status,
    ).toBe(400);
  });
});

describe("spider_jars 地址检测", () => {
  it("单条检测：GET 干净地址，2xx 可达并落库健康状态与延迟；非 2xx 记失败原因", async () => {
    let requested = "";
    const { req, overview } = await makeApp(async (input) => {
      requested = String(input);
      return new Response("jar-bytes", { status: 200 });
    });
    const created = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({
        name: "检测包",
        url: "https://jar.example.com/check.jar;md5;abc123",
      }),
    });
    expect(created.status).toBe(201);
    const jar = (await created.json()) as { id: number };

    const before = (await overview()).spiderJars.find((j) => j.id === jar.id)!;
    expect(before.healthStatus).toBe("unknown");
    expect(before.lastCheck).toBeNull();

    const okRes = await req(`/api/settings-pools/spider-jars/${jar.id}/check`, {
      method: "POST",
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      ok: boolean;
      latencyMs: number;
      reason: string | null;
    };
    expect(okBody).toMatchObject({ ok: true, reason: null });
    expect(typeof okBody.latencyMs).toBe("number");
    // 探测使用拆掉 md5 后缀后的干净地址
    expect(requested).toBe("https://jar.example.com/check.jar");

    const afterOk = (await overview()).spiderJars.find((j) => j.id === jar.id)!;
    expect(afterOk.healthStatus).toBe("ok");
    expect(afterOk.lastCheck).toMatchObject({ ok: true, reason: null });
    expect(typeof afterOk.lastCheck!.checkedAt).toBe("string");

    const { req: failReq, overview: failOverview } = await makeApp(
      async () => new Response("nope", { status: 503 }),
    );
    const failCreated = await failReq("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "失效包", url: "https://jar.example.com/fail.jar" }),
    });
    const failJar = (await failCreated.json()) as { id: number };
    const failRes = await failReq(`/api/settings-pools/spider-jars/${failJar.id}/check`, {
      method: "POST",
    });
    expect(await failRes.json()).toMatchObject({ ok: false, reason: "HTTP 503" });
    const afterFail = (await failOverview()).spiderJars.find((j) => j.id === failJar.id)!;
    expect(afterFail.healthStatus).toBe("failed");
    expect(afterFail.lastCheck).toMatchObject({ ok: false, reason: "HTTP 503" });

    // 不存在的 id → 404
    expect(
      (await req("/api/settings-pools/spider-jars/999/check", { method: "POST" })).status,
    ).toBe(404);
  });

  it("修改地址后旧检测结果作废；仅改名或改 md5 时保留", async () => {
    const { req, overview } = await makeApp(async () => new Response("jar", { status: 200 }));
    const created = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "原包", url: "https://jar.example.com/a.jar" }),
    });
    const jar = (await created.json()) as { id: number };
    await req(`/api/settings-pools/spider-jars/${jar.id}/check`, { method: "POST" });
    expect((await overview()).spiderJars.find((j) => j.id === jar.id)!.healthStatus).toBe("ok");

    // 仅改名：保留检测结果
    const renamed = await req(`/api/settings-pools/spider-jars/${jar.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "新名字", url: "https://jar.example.com/a.jar" }),
    });
    expect(renamed.status).toBe(200);
    expect((await overview()).spiderJars.find((j) => j.id === jar.id)!.healthStatus).toBe("ok");

    // 改地址：重置为未测
    const moved = await req(`/api/settings-pools/spider-jars/${jar.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: "新名字", url: "https://jar.example.com/b.jar" }),
    });
    expect(moved.status).toBe(200);
    const after = (await overview()).spiderJars.find((j) => j.id === jar.id)!;
    expect(after.healthStatus).toBe("unknown");
    expect(after.lastCheck).toBeNull();
  });

  it("批量检测：并发探测、成功/失败落库、不存在计 missing，非法参数 400", async () => {
    const { req, overview } = await makeApp(async (url) =>
      url.includes("fail")
        ? new Response("nope", { status: 503 })
        : new Response("jar", { status: 200 }),
    );
    const okRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "可用包", url: "https://jar.example.com/ok.jar" }),
    });
    const okJar = (await okRes.json()) as { id: number };
    const failRes = await req("/api/settings-pools/spider-jars", {
      method: "POST",
      body: JSON.stringify({ name: "失效包", url: "https://jar.example.com/fail.jar" }),
    });
    const failJar = (await failRes.json()) as { id: number };

    const badBodies = [[0], [-1], ["x"], Array.from({ length: 101 }, (_, i) => i + 1)];
    for (const ids of badBodies) {
      const res = await req("/api/settings-pools/spider-jars/batch/check", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      expect(res.status).toBe(400);
    }
    expect(
      await (
        await req("/api/settings-pools/spider-jars/batch/check", {
          method: "POST",
          body: JSON.stringify({ ids: [] }),
        })
      ).json(),
    ).toEqual({ checked: 0, missing: 0, results: [] });

    const res = await req("/api/settings-pools/spider-jars/batch/check", {
      method: "POST",
      body: JSON.stringify({ ids: [okJar.id, failJar.id, 99999] }),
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

    const listed = (await overview()).spiderJars;
    expect(listed.find((j) => j.id === okJar.id)!.healthStatus).toBe("ok");
    expect(listed.find((j) => j.id === failJar.id)!.healthStatus).toBe("failed");
    expect(listed.find((j) => j.id === failJar.id)!.lastCheck!.reason).toBe("HTTP 503");
  });
});
