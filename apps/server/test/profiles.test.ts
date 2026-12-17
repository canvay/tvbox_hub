import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import type { TvboxRepoConfig } from "@tvbox-hub/shared";
import { flagItems, liveChannelGroups, liveChannels, liveGroups, spiderJars, wallpapers } from "../src/db/schema.js";

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

/** 建应用（内存库 + 迁移 + 登录态请求函数） */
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
  const addSite = async (name: string, url: string) => {
    const res = await req("/api/sites", {
      method: "POST",
      body: JSON.stringify({ name, type: 1, url }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: number };
  };
  return { req, rawApp, addSite, appDb };
}

/** 直接往 flags 池补一条（种子已有 youku/qq/iqiyi/m3u8） */
async function addFlagValue(appDb: Awaited<ReturnType<typeof makeApp>>["appDb"], value: string) {
  await appDb.db.insert(flagItems).values({ value });
}

describe("方案管理 CRUD 与 slug 校验", () => {
  it("未登录一律 401（方案管理端点不受输出白名单影响）", async () => {
    const { rawApp } = await makeApp();
    expect((await rawApp("/api/profiles")).status).toBe(401);
    expect(
      (
        await rawApp("/api/profiles", {
          method: "POST",
          body: JSON.stringify({ name: "x", slug: "x" }),
        })
      ).status,
    ).toBe(401);
    expect((await rawApp("/api/profiles/1/members")).status).toBe(401);
  });

  it("slug 校验矩阵：合法通过，非法/保留字/重名拒绝", async () => {
    const { req } = await makeApp();

    // 合法：小写字母、数字、连字符，1~32 位
    for (const slug of ["family", "a1-b2", "x".repeat(32)]) {
      const res = await req("/api/profiles", {
        method: "POST",
        body: JSON.stringify({ name: `方案-${slug.slice(0, 4)}`, slug }),
      });
      expect(res.status, slug).toBe(201);
    }

    // 非法：空 / 超长 / 大写 / 下划线 / 中文
    for (const slug of ["", "x".repeat(33), "ABC", "a_b", "中文方案"]) {
      const res = await req("/api/profiles", {
        method: "POST",
        body: JSON.stringify({ name: "x", slug }),
      });
      expect(res.status, slug).toBe(400);
    }

    // 保留字：repo / live / default
    for (const slug of ["repo", "live", "default"]) {
      const res = await req("/api/profiles", {
        method: "POST",
        body: JSON.stringify({ name: "x", slug }),
      });
      expect(res.status, slug).toBe(400);
    }

    // 重名 slug → 409
    const dupe = await req("/api/profiles", {
      method: "POST",
      body: JSON.stringify({ name: "重复", slug: "family" }),
    });
    expect(dupe.status).toBe(409);
  });

  it("列表/改名/删除：默认方案不可删，自定义方案可删", async () => {
    const { req } = await makeApp();
    const created = (await (
      await req("/api/profiles", {
        method: "POST",
        body: JSON.stringify({ name: "儿童模式", slug: "kids" }),
      })
    ).json()) as { id: number };

    // 列表包含默认方案（在最前）与新建方案
    const list = (await (await req("/api/profiles")).json()) as {
      items: Array<{ id: number; slug: string }>;
    };
    expect(list.items[0]!.slug).toBe("default");
    expect(list.items.some((p) => p.slug === "kids")).toBe(true);

    // 改名
    const renamed = (await (
      await req(`/api/profiles/${created.id}`, {
        method: "PUT",
        body: JSON.stringify({ name: "儿童方案" }),
      })
    ).json()) as { name: string };
    expect(renamed.name).toBe("儿童方案");

    // slug 不可修改
    const slugChange = await req(`/api/profiles/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ slug: "new-slug" }),
    });
    expect(slugChange.status).toBe(400);

    // 默认方案不可删
    const delDefault = await req("/api/profiles/1", { method: "DELETE" });
    expect(delDefault.status).toBe(400);

    // 自定义方案可删；删除后其输出地址 404
    expect((await req(`/api/profiles/${created.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await req("/api/config/p/kids.json")).status).toBe(404);
  });

  it("不存在的方案：成员/更新/删除均 404", async () => {
    const { req } = await makeApp();
    expect((await req("/api/profiles/999/members")).status).toBe(404);
    expect(
      (await req("/api/profiles/999", { method: "PUT", body: JSON.stringify({ name: "x" }) }))
        .status,
    ).toBe(404);
    expect((await req("/api/profiles/999", { method: "DELETE" })).status).toBe(404);
  });
});

describe("自定义方案输出 /api/config/p/{slug}.json|.txt", () => {
  it("成员一致性：只输出勾选的站点/解析器，flags 按方案勾选", async () => {
    const { req, addSite, appDb } = await makeApp();
    const inProfile = await addSite("入方案站", "https://in.example.com/api.php/provide/vod");
    const notInProfile = await addSite("不入站", "https://out.example.com/api.php/provide/vod");
    const parseRes = await req("/api/parses", {
      method: "POST",
      body: JSON.stringify({ name: "方案解析", type: 0, url: "https://jx.example.com/?url=" }),
    });
    const parse = (await parseRes.json()) as { id: number };

    const profile = (await (
      await req("/api/profiles", {
        method: "POST",
        body: JSON.stringify({ name: "精简方案", slug: "lean" }),
      })
    ).json()) as { id: number };

    // 勾选成员 + flags（池 value）
    await req(`/api/profiles/${profile.id}/members`, {
      method: "PUT",
      body: JSON.stringify({ siteIds: [inProfile.id], channelIds: [], parseIds: [parse.id] }),
    });
    await req(`/api/profiles/${profile.id}`, {
      method: "PUT",
      body: JSON.stringify({ flagValues: ["youku", "m3u8"] }),
    });

    const cfg = (await (
      await req("/api/config/p/lean.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg.sites).toHaveLength(1);
    expect(cfg.sites[0]!.key).toBe(`hub_${inProfile.id}`);
    expect(cfg.sites[0]!.name).toBe("入方案站");
    expect(cfg.parses).toHaveLength(1);
    expect(cfg.parses[0]!.name).toBe("方案解析");
    expect(cfg.flags).toEqual(["youku", "m3u8"]);
    // 未设置壁纸/spider 时不输出 wallpaper 字段，spider 留空
    expect(cfg.spider).toBe("");
    expect("wallpaper" in cfg).toBe(false);

    // 移出成员 → 输出立即排除
    await req(`/api/profiles/${profile.id}/members`, {
      method: "PUT",
      body: JSON.stringify({ siteIds: [], channelIds: [], parseIds: [parse.id] }),
    });
    const cfg2 = (await (
      await req("/api/config/p/lean.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg2.sites).toHaveLength(0);
    expect(notInProfile).toBeDefined();
  });

  it("自定义方案：成员数组顺序贯通成员接口与输出配置", async () => {
    const { req, addSite } = await makeApp();
    const a = await addSite("排序甲", "https://sort-a.example.com/api.php/provide/vod");
    const b = await addSite("排序乙", "https://sort-b.example.com/api.php/provide/vod");
    const c = await addSite("排序丙", "https://sort-c.example.com/api.php/provide/vod");
    await req("/api/profiles", {
      method: "POST",
      body: JSON.stringify({ name: "排序方案", slug: "sorted" }),
    });

    // 逆序写入站点 id，验证顺序不被站点 id 升序覆盖
    const ordered = [c.id, a.id, b.id];
    const put = await req("/api/profiles/sorted/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: ordered, channelIds: [], parseIds: [] }),
    });
    expect(put.status).toBe(200);
    const members = (await put.json()) as { siteIds: number[] };
    expect(members.siteIds).toEqual(ordered);

    const reloaded = (await (
      await req("/api/profiles/sorted/members")
    ).json()) as { siteIds: number[] };
    expect(reloaded.siteIds).toEqual(ordered);

    const cfg = (await (
      await req("/api/config/p/sorted.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg.sites.map((s) => s.name)).toEqual(["排序丙", "排序甲", "排序乙"]);

    // 重复 id 破坏位置语义，边界直接拒绝
    expect(
      (
        await req("/api/profiles/sorted/members", {
          method: "PUT",
          body: JSON.stringify({ siteIds: [a.id, a.id], channelIds: [], parseIds: [] }),
        })
      ).status,
    ).toBe(400);
  });

  it("未勾选 flags 时输出空数组（显式选择而非兜底）", async () => {
    const { req } = await makeApp();
    await req("/api/profiles", {
      method: "POST",
      body: JSON.stringify({ name: "空方案", slug: "empty" }),
    });
    const cfg = (await (await req("/api/config/p/empty.json")).json()) as TvboxRepoConfig;
    expect(cfg.flags).toEqual([]);
    expect(cfg.sites).toEqual([]);
  });

  it("成员中的频道经 txt 输出，json 的 lives 指向方案自己的 txt 地址", async () => {
    const { req, appDb } = await makeApp();
    const [group] = await appDb.db
      .insert(liveGroups)
      .values({ name: "测试分组" })
      .returning();
    const [channel] = await appDb.db
      .insert(liveChannels)
      .values({ name: "频道甲", urls: JSON.stringify([{ url: "http://a.com/1.m3u8" }]) })
      .returning();
    await appDb.db
      .insert(liveChannelGroups)
      .values({ channelId: channel!.id, groupId: group!.id });

    await req("/api/profiles", {
      method: "POST",
      body: JSON.stringify({ name: "直播方案", slug: "live-test" }),
    });
    // 频道入池未入方案 → txt 不含
    const txt0 = await req("/api/config/p/live-test.txt");
    expect(await txt0.text()).not.toContain("频道甲");

    // 订阅成员 → txt 输出；json lives 外链指向订阅地址
    const created = await req("/api/live-subscriptions", {
      method: "POST",
      body: JSON.stringify({ name: "方案订阅", slug: "profile-live" }),
    });
    const sub = (await created.json()) as { id: number };
    await req(`/api/live-subscriptions/${sub.id}/groups`, {
      method: "PUT",
      body: JSON.stringify({ groupIds: [group!.id] }),
    });
    await req("/api/profiles/live-test/members", {
      method: "PUT",
      body: JSON.stringify({
        siteIds: [],
        channelIds: [],
        parseIds: [],
        // 频道组成员进入 txt；外链订阅成员只进 json 的 lives
        liveMembers: [
          { kind: "group", id: group!.id },
          { kind: "subscription", id: sub.id, form: "external" },
        ],
      }),
    });
    const txt1 = await req("/api/config/p/live-test.txt");
    expect(txt1.status).toBe(200);
    expect(await txt1.text()).toContain("频道甲");

    const cfg = (await (
      await req("/api/config/p/live-test.json")
    ).json()) as TvboxRepoConfig;
    expect(cfg.lives).toHaveLength(2);
    expect(cfg.lives[0]).toMatchObject({ group: "测试分组" });
    expect(cfg.lives[1]!.url).toContain("/api/live/s/profile-live.txt");
    // 默认方案的 live.txt 不受影响
    const defaultTxt = await req("/api/config/live.txt");
    expect(await defaultTxt.text()).not.toContain("频道甲");
  });

  it("wallpaper/spider 单选：设置后输出，置 null 后移除", async () => {
    const { req, appDb } = await makeApp();
    const [wp] = await appDb.db
      .insert(wallpapers)
      .values({ name: "默认壁纸", url: "https://wp.example.com/bg.jpg" })
      .returning();
    const [jar] = await appDb.db
      .insert(spiderJars)
      .values({ name: "社区 jar", url: "https://jar.example.com/spider.jar" })
      .returning();
    await addFlagValue(appDb, "custom-flag");

    await req("/api/profiles", {
      method: "POST",
      body: JSON.stringify({ name: "搭配方案", slug: "styled" }),
    });
    const put = await req("/api/profiles/styled", {
      method: "PUT",
      body: JSON.stringify({ wallpaperId: wp!.id, spiderId: jar!.id, flagValues: ["custom-flag"] }),
    });
    expect(put.status).toBe(200);

    const cfg = (await (await req("/api/config/p/styled.json")).json()) as TvboxRepoConfig;
    expect(cfg.wallpaper).toBe("https://wp.example.com/bg.jpg");
    expect(cfg.spider).toBe("https://jar.example.com/spider.jar");
    expect(cfg.flags).toEqual(["custom-flag"]);

    // 引用不存在的池条目 → 400
    const badWp = await req("/api/profiles/styled", {
      method: "PUT",
      body: JSON.stringify({ wallpaperId: 9999 }),
    });
    expect(badWp.status).toBe(400);

    // 池中不存在的 flags value → 400
    const badFlag = await req("/api/profiles/styled", {
      method: "PUT",
      body: JSON.stringify({ flagValues: ["no-such-flag"] }),
    });
    expect(badFlag.status).toBe(400);

    // 置 null 移除
    await req("/api/profiles/styled", {
      method: "PUT",
      body: JSON.stringify({ wallpaperId: null, spiderId: null }),
    });
    const cfg2 = (await (await req("/api/config/p/styled.json")).json()) as TvboxRepoConfig;
    expect("wallpaper" in cfg2).toBe(false);
    expect(cfg2.spider).toBe("");
  });

  it("未知 slug / 非法文件名 → 404；默认方案输出地址不变", async () => {
    const { req, rawApp } = await makeApp();
    expect((await req("/api/config/p/no-such.json")).status).toBe(404);
    expect((await req("/api/config/p/no-such.txt")).status).toBe(404);
    // 非法文件名（不带后缀 / 多级路径）404
    expect((await rawApp("/api/config/p/plain")).status).toBe(404);

    // 默认方案 URL 不变、结构不变（票 14 重构不改变对外行为）
    const res = await rawApp("/api/config/repo.json");
    expect(res.status).toBe(200);
    const cfg = (await res.json()) as TvboxRepoConfig;
    expect(cfg.spider).toBe("");
    expect(cfg.sites).toEqual([]);
    expect(cfg.parses).toEqual([]);
    expect(cfg.rules).toEqual([]);
    expect(cfg.flags).toEqual(["youku", "qq", "iqiyi", "m3u8"]);
    expect((await rawApp("/api/config/live.txt")).status).toBe(200);
  });

  it("自定义方案输出公开可访问（TVBox 客户端无登录态）", async () => {
    const { req, rawApp } = await makeApp();
    await req("/api/profiles", {
      method: "POST",
      body: JSON.stringify({ name: "访客方案", slug: "guest" }),
    });
    // 无 cookie 也能拿到（公开白名单前缀 /api/config/p/）
    const res = await rawApp("/api/config/p/guest.json");
    expect(res.status).toBe(200);
    const txt = await rawApp("/api/config/p/guest.txt");
    expect(txt.status).toBe(200);
  });
});

describe("设置项池只读选项（票 15 编辑器数据源）", () => {
  it("返回 flags 池 value 与空 wallpapers/spiderJars", async () => {
    const { req } = await makeApp();
    const res = await req("/api/profiles/pool-options");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      flagValues: string[];
      wallpapers: unknown[];
      spiderJars: unknown[];
    };
    // 迁移 0007 预置的四个 flags
    expect(body.flagValues).toEqual(["youku", "qq", "iqiyi", "m3u8"]);
    expect(body.wallpapers).toEqual([]);
    expect(body.spiderJars).toEqual([]);
  });

  it("未登录 401", async () => {
    const { rawApp } = await makeApp();
    expect((await rawApp("/api/profiles/pool-options")).status).toBe(401);
  });
});

describe("默认方案成员端点兼容（票 13 形状）", () => {
  it("default 与数字 id 两种寻址等价，set-replace 后含 flagValues", async () => {
    const { req, addSite } = await makeApp();
    const site = await addSite("成员站", "https://m.example.com/api.php/provide/vod");

    const viaSlug = (await (
      await req("/api/profiles/default/members")
    ).json()) as { siteIds: number[]; flagValues: string[] };
    expect(viaSlug.flagValues).toEqual(["youku", "qq", "iqiyi", "m3u8"]);

    await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: [site.id], channelIds: [], parseIds: [] }),
    });
    const viaId = (await (
      await req("/api/profiles/1/members")
    ).json()) as { siteIds: number[]; flagValues: string[] };
    expect(viaId.siteIds).toEqual([site.id]);
    expect(viaId.flagValues).toEqual(["youku", "qq", "iqiyi", "m3u8"]);
  });

  it("非法成员集合 → 400；flags 不随成员 PUT 改变", async () => {
    const { req } = await makeApp();
    const bad = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: [-1], channelIds: [], parseIds: [] }),
    });
    expect(bad.status).toBe(400);
    const bad2 = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: "x", channelIds: [], parseIds: [] }),
    });
    expect(bad2.status).toBe(400);
  });
});

describe("方案站点唯一约束", () => {
  it("同一真实站点只能有一个接口进入方案", async () => {
    const { req } = await makeApp();
    await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "profile.example.com", name: "方案唯一站" }),
    });
    const a = (
      await (
        await req("/api/sites", {
          method: "POST",
          body: JSON.stringify({ name: "接口甲", type: 1, url: "https://profile.example.com/a.php" }),
        })
      ).json()
    ) as { id: number };
    const b = (
      await (
        await req("/api/sites", {
          method: "POST",
          body: JSON.stringify({ name: "接口乙", type: 1, url: "https://profile.example.com/b.php" }),
        })
      ).json()
    ) as { id: number };

    const ok = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: [a.id], channelIds: [], parseIds: [] }),
    });
    expect(ok.status).toBe(200);

    const conflict = await req("/api/profiles/default/members", {
      method: "PUT",
      body: JSON.stringify({ siteIds: [a.id, b.id], channelIds: [], parseIds: [] }),
    });
    expect(conflict.status).toBe(400);
    expect((await conflict.json()) as { error: string }).toMatchObject({
      error: expect.stringContaining("方案唯一站"),
    });
  });
});
