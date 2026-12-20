import { describe, it, expect, beforeAll } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { parseLooseJson, parseTvboxConfig } from "@tvbox-hub/shared";
import type { ParsedSiteEntry, Site } from "@tvbox-hub/shared";
import { extractHostFromScript } from "../src/spider-host.js";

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
  lives: [
    { name: "示例直播组", type: 0, url: "https://live.example.com/tv.txt" },
    { name: "缺url直播", type: 0 },
    { name: "重复直播", type: 0, url: "https://live.example.com/tv.txt" },
  ],
  parses: [
    { name: "示例解析器", type: 0, url: "https://parse.example.com/jx.php" },
    { name: "坏type解析", type: 9, url: "https://x.com/jx.php" },
  ],
  spider: "https://jar.example.com/spider.jar;md5;abc123,https://jar2.example.com/x.jar,not-a-url",
});

describe("parseTvboxConfig 纯函数", () => {
  it("提取合法条目、跳过非法条目并给出 warnings、批内去重", () => {
    const { sites, lives, parses, spiders, warnings } = parseTvboxConfig(SAMPLE_CONFIG);
    expect(sites.map((s) => s.name)).toEqual(["好站", "爬虫源"]);
    expect(sites[0]!.type).toBe(1);
    expect(sites[1]!.type).toBe(3);
    expect(sites[1]!.api).toBe("csp_XXX");
    // 资源站 host：普通站取 api；java 爬虫源（csp_ + jar）跳过
    expect(sites[0]!.host).toBe("good.example.com");
    expect(sites[1]!.host).toBeNull();
    // 直播/解析器条目（票 21）：缺 url / 坏 type / 重复地址各自跳过
    expect(lives.map((l) => l.name)).toEqual(["示例直播组"]);
    expect(lives[0]!.url).toBe("https://live.example.com/tv.txt");
    expect(parses.map((p) => p.name)).toEqual(["示例解析器"]);
    expect(parses[0]!.type).toBe(0);
    // Jar 包条目（票 25 / 票 34）：url 存干净地址、md5 拆出独立字段、suffix 供回拼
    expect(spiders).toHaveLength(2);
    expect(spiders[0]).toMatchObject({
      name: "spider.jar",
      url: "https://jar.example.com/spider.jar",
      md5: "abc123",
      suffix: ";md5;abc123",
      source: "spider",
    });
    expect(spiders[1]).toMatchObject({ name: "x.jar", url: "https://jar2.example.com/x.jar" });
    expect(warnings).toHaveLength(7);
    expect(warnings.some((w) => w.includes("缺少 api"))).toBe(true);
    expect(warnings.some((w) => w.includes("type 必须是"))).toBe(true);
    expect(warnings.some((w) => w.includes("既无 channels 也无 url"))).toBe(true);
    expect(warnings.some((w) => w.includes("直播地址重复"))).toBe(true);
    expect(warnings.some((w) => w.includes("解析器 type 必须是"))).toBe(true);
    expect(warnings.some((w) => w.includes("不是 http(s) URL"))).toBe(true);
  });

  it("爬虫源 host 在解析阶段留空；常规站点取 api 所在资源站", () => {
    const cfg = JSON.stringify({
      sites: [
        { name: "java站", type: 3, api: "csp_Demo", jar: "https://cdn.example.com/spider.jar" },
        { name: "js站", type: 3, api: "https://script.example.com/spider.js" },
        { name: "普通站", type: 1, api: "https://api.example.com/api.php/provide/vod" },
      ],
    });
    const { sites } = parseTvboxConfig(cfg);
    expect(sites.map((s) => s.host)).toEqual([null, null, "api.example.com"]);
  });

  it("extractHostFromScript：从脚本内容取资源站 host，排除脚本自身与代码托管", () => {
    const script = `
      var host = "https://res.example.com";
      var api = 'https://res.example.com/api.php';
      var cdn = "https://cdn.jsdelivr.net/npm/x";
      var self = "https://script.example.com/spider.js";
    `;
    expect(extractHostFromScript(script, "https://script.example.com/spider.js")).toBe(
      "res.example.com",
    );
    expect(extractHostFromScript("无地址", "https://script.example.com/spider.js")).toBeNull();
    // 显式 host: 字段优先于正文里出现的其他 URL
    expect(
      extractHostFromScript(
        "var rule={host:'https://explicit.example.com'}; var x='https://other.example.com'",
        "https://script.example.com/spider.js",
      ),
    ).toBe("explicit.example.com");
    // 注释里的示例地址不参与；兼容 let host = '...' 赋值形式
    const embyRule = `/*"Emby服务器URL (例如 http://localhost:8096): "*/
let host = 'https://link01.okemby.org:8443/';
const headers = { 'Referer': host + '/' };`;
    expect(extractHostFromScript(embyRule, "https://easyzz.dpdns.org/js/Emby-Easy.js")).toBe(
      "link01.okemby.org:8443",
    );
  });

  it("Python 脚本：剥离 # 注释并解析 host = 字面量", () => {
    const pyRule = `# 示例地址 http://localhost:8096 不应被采用
host = 'https://pyres.example.com:8080'
base_url = host
`;
    expect(extractHostFromScript(pyRule, "https://script.example.com/spider.py", "python")).toBe(
      "pyres.example.com:8080",
    );
    // 注释里的地址被剥离后不参与频率兜底
    expect(
      extractHostFromScript(
        "# http://comment.example.com\nfoo = 'bar'",
        "https://script.example.com/spider.py",
        "python",
      ),
    ).toBeNull();
  });

  it("非法 JSON / 无 sites 数组抛出明确错误", () => {
    expect(() => parseTvboxConfig("<html>err</html>")).toThrow("不是合法 JSON");
    expect(() => parseTvboxConfig(JSON.stringify({ storeHouse: [] }))).toThrow("sites 数组");
  });

  it("spider 相对路径按 baseUrl 补全（票 25；qist 形状 ./jar/x.txt;md5;…）", () => {
    const relative = JSON.stringify({
      sites: [{ key: "a", name: "占位站", type: 1, api: "https://a.example.com/api" }],
      spider: "./jar/fan.txt;md5;260ed9feb9da3e76147be7ee9e017005",
    });
    // 有 baseUrl：补全为绝对地址，md5 拆出独立字段、原始后缀留在 suffix
    const withBase = parseTvboxConfig(relative, {
      baseUrl: "https://q.example.com/master/fty.json",
    });
    expect(withBase.spiders).toHaveLength(1);
    expect(withBase.spiders[0]).toMatchObject({
      name: "fan.txt",
      url: "https://q.example.com/master/jar/fan.txt",
      md5: "260ed9feb9da3e76147be7ee9e017005",
      suffix: ";md5;260ed9feb9da3e76147be7ee9e017005",
      source: "spider",
    });
    expect(withBase.warnings).toHaveLength(0);

    // 无 baseUrl：无法补全，跳过并给 warning
    const noBase = parseTvboxConfig(relative);
    expect(noBase.spiders).toHaveLength(0);
    expect(noBase.warnings.some((w) => w.includes("无法按配置地址补全"))).toBe(true);
  });

  it("站点/直播/解析器的相对地址按 baseUrl 补全，csp_ 类名等非路径形态原样保留", () => {
    const relative = JSON.stringify({
      sites: [
        { key: "a", name: "相对采集", type: 1, api: "./api/vod.php" },
        { key: "b", name: "上层采集", type: 1, api: "../vod.php?ac=list" },
        { key: "c", name: "爬虫类名", type: 3, api: "csp_Demo" },
        { key: "d", name: "爬虫脚本", type: 3, api: "./js/demo.js" },
      ],
      lives: [{ name: "相对直播", type: 0, url: "./live/tv.txt" }],
      parses: [
        { name: "相对解析", type: 0, url: "./parse/jx.php" },
        { name: "特殊值", type: 2, url: "Serial" },
      ],
    });
    const baseUrl = "https://q.example.com/master/config.json";
    const parsed = parseTvboxConfig(relative, { baseUrl });
    expect(parsed.sites.map((s) => s.api)).toEqual([
      "https://q.example.com/master/api/vod.php",
      "https://q.example.com/vod.php?ac=list",
      "csp_Demo",
      "https://q.example.com/master/js/demo.js",
    ]);
    // 爬虫类型仍按补全后的地址推断
    expect(parsed.sites.map((s) => s.spiderType)).toEqual([null, null, "java", "js"]);
    expect(parsed.lives[0]!.url).toBe("https://q.example.com/master/live/tv.txt");
    expect(parsed.parses.map((p) => p.url)).toEqual([
      "https://q.example.com/master/parse/jx.php",
      "Serial",
    ]);
    expect(parsed.warnings).toEqual([]);

    // 无 baseUrl：相对地址保持原样，非 type=3 的采集站会被跳过并警告
    const noBase = parseTvboxConfig(relative);
    expect(noBase.sites.map((s) => s.api)).toEqual(["csp_Demo", "./js/demo.js"]);
    expect(noBase.warnings.some((w) => w.includes("不是 http(s) URL"))).toBe(true);
  });

  it("Java 站点显示所在 jar 包地址：站点级 jar 优先，否则用顶层 spider 全局 jar", () => {
    const cfg = JSON.stringify({
      spider: "https://q.example.com/master/global.jar;md5;abc,https://q.example.com/other.jar",
      sites: [
        { key: "a", name: "默认jar", type: 3, api: "csp_A" },
        { key: "b", name: "站点jar", type: 3, api: "csp_B", jar: "./jars/local.jar;md5;def" },
        { key: "c", name: "脚本源", type: 3, api: "./js/demo.js" },
      ],
    });
    const baseUrl = "https://q.example.com/master/config.json";
    const parsed = parseTvboxConfig(cfg, { baseUrl });
    expect(parsed.sites[0]!.jarUrl).toBe("https://q.example.com/master/global.jar");
    expect(parsed.sites[1]!.jarUrl).toBe("https://q.example.com/master/jars/local.jar");
    expect(parsed.sites[2]!.jarUrl).toBeNull(); // js 脚本不显示 jar
  });

  it("汇总配置里所有 spider jar：顶层 spider + 站点 jar + 直播 jar，按地址去重并标来源", () => {
    const cfg = JSON.stringify({
      spider: "https://q.example.com/master/global.jar,https://q.example.com/master/global.jar",
      sites: [
        { key: "a", name: "甲站", type: 3, api: "csp_A", jar: "./jars/a.jar;md5;123" },
        {
          key: "b",
          name: "乙站",
          type: 3,
          api: "csp_B",
          jar: "https://q.example.com/master/global.jar",
        },
        { key: "c", name: "丙站", type: 1, api: "https://x.example.com/api" },
      ],
      lives: [
        { name: "央视", type: 0, url: "https://live.example.com/tv.txt", jar: "./jars/live.jar" },
      ],
    });
    const parsed = parseTvboxConfig(cfg, { baseUrl: "https://q.example.com/master/config.json" });
    expect(parsed.spiders.map((s) => s.url)).toEqual([
      "https://q.example.com/master/global.jar",
      "https://q.example.com/master/jars/a.jar",
      "https://q.example.com/master/jars/live.jar",
    ]);
    expect(parsed.spiders[1]!.md5).toBe("123");
    expect(parsed.spiders.map((s) => s.source)).toEqual(["spider", "site", "live"]);
    expect(parsed.spiders[1]!.detail).toBe("甲站");
    expect(parsed.spiders[2]!.detail).toBe("央视");
  });

  it("容忍社区配置的注释、尾逗号与 JS 风格转义，字符串内 // 原样保留", () => {
    const loose = `{
//数据接口
"sites": [
  { "key": "a", "name": "注释配置站", "type": 1, "api": "https://loose.example.com/api.php/provide/vod", "ext": "updatePlayerSource(\\'&&\\', this\\)", }, // 行尾注释
  /* 块注释 */
  { "key": "b", "name": "第二站", "type": 1, "api": "https://loose.example.com/2/vod", },
],}`;
    const { sites, warnings } = parseTvboxConfig(loose);
    expect(sites).toHaveLength(2);
    expect(sites[0]!.api).toBe("https://loose.example.com/api.php/provide/vod");
    // 非法转义 \' 与 \) 按字面字符处理（JSON5 NonEscapeCharacter）
    expect(sites[0]!.ext).toBe("updatePlayerSource('&&', this)");
    expect(warnings).toHaveLength(0);
  });

  it("parseLooseJson：注释、尾逗号与非法转义都能解析", () => {
    const text = String.raw`{
  // 行注释
  "name": "A",
  "note": "updatePlayerSource(\'&&\', this\)",
  "list": [1, 2,],
}`;
    const parsed = parseLooseJson<{ name: string; note: string; list: number[] }>(text);
    expect(parsed.name).toBe("A");
    expect(parsed.note).toBe("updatePlayerSource('&&', this)");
    expect(parsed.list).toEqual([1, 2]);
  });

  it("Java 接口绑定：自带 jar 优先、顶层全局 jar 回退、两者皆无效", () => {
    const cfg = JSON.stringify({
      sites: [
        { name: "自带 jar", type: 3, api: "csp_A", jar: "https://j.example.com/a.jar;md5;aaaa" },
        { name: "顶层回退", type: 3, api: "csp_B" },
        { name: "无 jar", type: 3, api: "csp_C" },
        { name: "普通站", type: 1, api: "https://x.example.com/api" },
      ],
      spider: "https://j.example.com/global.jar;md5;bbbb",
    });
    const parsed = parseTvboxConfig(cfg);
    const byName = Object.fromEntries(parsed.sites.map((s) => [s.name, s]));
    expect(byName["自带 jar"]!.jarBinding).toMatchObject({
      url: "https://j.example.com/a.jar",
      md5: "aaaa",
      suffix: ";md5;aaaa",
      source: "site",
    });
    expect(byName["顶层回退"]!.jarBinding).toMatchObject({
      url: "https://j.example.com/global.jar",
      md5: "bbbb",
      source: "global",
    });
    // 顶层也没有 spider 时，Java 接口才算无效
    const noGlobal = parseTvboxConfig(
      JSON.stringify({ sites: [{ name: "无 jar", type: 3, api: "csp_C" }] }),
    );
    expect(noGlobal.sites[0]!.jarBinding).toBeNull();
    expect(byName["普通站"]!.jarBinding).toBeNull();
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
      lives: Array<{ name: string; url: string; groupExists: boolean }>;
      parses: Array<{ name: string; url: string; existing: boolean }>;
      spiders: Array<{ name: string; url: string; existing: boolean }>;
      warnings: string[];
    };
    expect(body.sites.map((s) => s.name)).toEqual(["好站", "爬虫源"]);
    expect(body.sites[0]!.existing).toBe(true); // 库内已有
    expect(body.sites[1]!.existing).toBe(false);
    // 直播/解析器预览：外部订阅条目带 sourceExists 标记
    expect(body.lives.map((l) => l.name)).toEqual(["示例直播组"]);
    expect(body.lives[0]!.sourceExists).toBe(false);
    expect(body.parses.map((p) => p.name)).toEqual(["示例解析器"]);
    expect(body.parses[0]!.existing).toBe(false);
    // spider 预览（票 25）：预览传了 baseUrl，"not-a-url" 段作为相对路径被补全，共 3 条
    expect(body.spiders).toHaveLength(3);
    expect(body.spiders[0]!.name).toBe("spider.jar");
    expect(body.spiders[0]!.existing).toBe(false);
    expect(body.warnings).toHaveLength(6);
  });

  it("预览：非 jar 爬虫源从脚本内容解析资源站 host，jar 类型跳过", async () => {
    const cfg = JSON.stringify({
      sites: [
        { name: "js爬虫", type: 3, api: "https://script.example.com/spider.js" },
        { name: "jar爬虫", type: 3, api: "csp_Demo", jar: "https://cdn.example.com/spider.jar" },
      ],
    });
    const scriptFetch: typeof fetch = async (input) => {
      const target =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : (input as Request).url;
      if (target === "https://script.example.com/spider.js") {
        return new Response(
          'var u="https://res.example.com"; var v="https://res.example.com/api.php";',
          { status: 200 },
        );
      }
      return new Response(cfg, { status: 200 });
    };
    const { req: reqScript } = await makeApp(scriptFetch);
    const res = await reqScript("/api/sites/import/preview", {
      method: "POST",
      body: JSON.stringify({ url: "https://remote.example.com/config.json" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { sites: Array<{ name: string; host: string | null }> };
    expect(body.sites.map((s) => s.host)).toEqual(["res.example.com", null]);
  });

  it("导入：创建接口并自动检测其关联站点（未关联的跳过）", async () => {
    await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "import-ok.example.com", name: "导入目标站" }),
    });
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [
          { name: "导入好站", type: 1, api: "https://import-ok.example.com/api.php/provide/vod" },
          {
            name: "导入爬虫",
            type: 3,
            api: "csp_IMPORT",
            jarBinding: {
              url: "https://jar.example.com/import.jar",
              md5: null,
              suffix: "",
              source: "site",
            },
          },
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
    expect(byName["导入好站"]!.siteName).toBe("导入目标站");
    expect(byName["导入爬虫"]!.siteName).toBeNull();
    // 爬虫类型由服务端按 api 推断，普通站点为 null
    expect(byName["导入爬虫"]!.spiderType).toBe("java");
    expect(byName["导入好站"]!.spiderType).toBeNull();
    const sites = (await (await req("/api/resource-sites")).json()) as {
      items: Array<{ name: string; healthStatus: string }>;
    };
    expect(sites.items.find((s) => s.name === "导入目标站")!.healthStatus).toBe("ok");
  });

  it("导入：地址一致直接跳过，不覆盖名称/类型", async () => {
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [{ name: "导入接口甲", type: 1, api: "https://tagged.example.com/api.php" }],
      }),
    });
    expect(res.status).toBe(200);
    let list = (await (await req("/api/sites")).json()) as { items: Site[] };
    const site = list.items.find((s) => s.name === "导入接口甲")!;
    expect(site).toBeTruthy();

    const res2 = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [
          {
            name: "导入接口甲新名",
            type: 1,
            api: "https://tagged.example.com/api.php",
            overwrite: true,
          },
        ],
      }),
    });
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as { imported: number; skipped: string[] };
    expect(body2.imported).toBe(0);
    expect(body2.skipped.some((s) => s.includes("接口地址已存在"))).toBe(true);
    list = (await (await req("/api/sites")).json()) as { items: Site[] };
    expect(list.items.find((s) => s.id === site.id)!.name).toBe("导入接口甲");
  });

  it("导入执行以服务端推断为准，不信任预览 payload；地址一致跳过不改动", async () => {
    const newApi = "./fresh.js";
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        // 客户端伪称 java，服务端应按 .js 推断为 js
        sites: [{ name: "新爬虫", type: 3, api: newApi, spiderType: "java" }],
      }),
    });
    expect(res.status).toBe(200);
    let list = (await (await req("/api/sites")).json()) as { items: Site[] };
    const created = list.items.find((s) => s.url === newApi)!;
    expect(created.spiderType).toBe("js");

    // 手动覆盖为 python 后，地址一致再次导入应跳过、不改动
    await req(`/api/sites/${created.id}`, {
      method: "PUT",
      body: JSON.stringify({ spiderType: "python" }),
    });
    const again = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [{ name: "改名爬虫", type: 3, api: newApi, overwrite: true }],
      }),
    });
    expect(again.status).toBe(200);
    list = (await (await req("/api/sites")).json()) as { items: Site[] };
    const unchanged = list.items.find((s) => s.url === newApi)!;
    expect(unchanged.name).toBe("新爬虫");
    expect(unchanged.spiderType).toBe("python");
  });

  it("导入：按目标站 host 自动建站，host 冲突复用，同批同 host 只建一次且自动检测", async () => {
    const { req: req3 } = await makeApp(okFetch);
    // 预置一个已有 host 的真实站点，用于验证 host 冲突时复用而非新建
    await req3("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "existing.example.com", name: "已有站" }),
    });
    const res = await req3("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [
          {
            name: "站甲",
            type: 1,
            api: "https://auto1.example.com/api.php",
            host: "auto1.example.com",
          },
          {
            name: "站乙",
            type: 1,
            api: "https://auto1.example.com/detail.php",
            host: "auto1.example.com",
          },
          {
            name: "站丙",
            type: 1,
            api: "https://existing.example.com/api.php",
            host: "existing.example.com",
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      imported: number;
      checkResults: Array<{ name: string; ok: boolean | null }>;
    };
    expect(body.imported).toBe(3);
    expect(body.checkResults.every((r) => r.ok === true)).toBe(true);

    const siteList = (await (await req3("/api/resource-sites")).json()) as {
      items: Array<{ host: string; name: string; healthStatus: string }>;
    };
    const auto = siteList.items.filter((s) => s.host === "auto1.example.com");
    expect(auto).toHaveLength(1); // 同批同 host 只建一次
    expect(auto[0]!.name).toBe("auto1.example.com"); // name 由 host 生成
    expect(auto[0]!.healthStatus).toBe("ok"); // 新建站点参与导入后检测
    expect(siteList.items.filter((s) => s.host === "existing.example.com")).toHaveLength(1);
    expect(siteList.items.find((s) => s.host === "existing.example.com")!.name).toBe("已有站");

    const interfaces = (await (await req3("/api/sites")).json()) as { items: Site[] };
    expect(interfaces.items.find((s) => s.name === "站甲")!.siteName).toBe("auto1.example.com");
    expect(interfaces.items.find((s) => s.name === "站乙")!.siteName).toBe("auto1.example.com");
    expect(interfaces.items.find((s) => s.name === "站丙")!.siteName).toBe("已有站");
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

  it("导入：关联站点检测失败时仍创建接口，站点标记 failed（不丢数据）", async () => {
    const { req: req2 } = await makeApp(async () => {
      throw new Error("网络不可达");
    });
    await req2("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "bad.example.com", name: "坏目标站" }),
    });
    const res = await req2("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [{ name: "导入坏站", type: 1, api: "https://bad.example.com/api.php/provide/vod" }],
      }),
    });
    expect(res.status).toBe(200);
    const list = (await (await req2("/api/sites")).json()) as { items: Site[] };
    expect(list.items.some((s) => s.name === "导入坏站")).toBe(true);
    const sites = (await (await req2("/api/resource-sites")).json()) as {
      items: Array<{ name: string; healthStatus: string }>;
    };
    expect(sites.items.find((s) => s.name === "坏目标站")!.healthStatus).toBe("failed");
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

  it("Java 接口导入：绑定 Jar 包落库、无绑定接口跳过并记 warning", async () => {
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        sites: [
          {
            name: "自带 jar 接口",
            type: 3,
            api: "csp_OWN",
            jar: "https://j.example.com/own.jar;md5;cccc",
            jarBinding: {
              url: "https://j.example.com/own.jar",
              md5: "cccc",
              suffix: ";md5;cccc",
              source: "site",
            },
          },
          {
            name: "顶层 jar 接口",
            type: 3,
            api: "csp_GLOBAL",
            jarBinding: {
              url: "https://j.example.com/global.jar",
              md5: "dddd",
              suffix: ";md5;dddd",
              source: "global",
            },
          },
          { name: "无效 Java", type: 3, api: "csp_INVALID" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { imported: number; skipped: string[] };
    expect(body.imported).toBe(2);
    expect(body.skipped.some((s) => s.includes("Java 接口未绑定 Jar 包"))).toBe(true);

    const pools = (await (await req("/api/settings-pools")).json()) as {
      spiderJars: Array<{ url: string; md5: string | null; interfaceCount: number }>;
    };
    const own = pools.spiderJars.find((j) => j.url === "https://j.example.com/own.jar")!;
    expect(own.md5).toBe("cccc");
    expect(own.interfaceCount).toBe(1);
    const global = pools.spiderJars.find((j) => j.url === "https://j.example.com/global.jar")!;
    expect(global.md5).toBe("dddd");
    expect(global.interfaceCount).toBe(1);
  });
});

describe("直播与解析器导入（票 21）", () => {
  let req: (path: string, init?: RequestInit) => Promise<Response>;

  beforeAll(async () => {
    ({ req } = await makeApp(okFetch));
  });

  it("外部订阅条目落成外部直播源；url 唯一、重复导入即更新", async () => {
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        lives: [
          { name: "导入直播组", url: "https://live-a.example.com/tv.txt", type: "0" },
          { name: "直播二", url: "https://live-b.example.com/tv.txt", epg: "http://epg.xml" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { livesImported: number; skipped: string[] };
    expect(body.livesImported).toBe(2);

    // 外部直播源列表出现两条，保留 type/epg
    const sources = (await (await req("/api/external-live-sources")).json()) as {
      items: Array<{
        name: string;
        url: string;
        type?: string;
        epg?: string;
        hasSnapshot: boolean;
      }>;
    };
    expect(sources.items).toHaveLength(2);
    expect(sources.items[0]).toMatchObject({
      name: "导入直播组",
      url: "https://live-a.example.com/tv.txt",
      type: "0",
      hasSnapshot: false,
    });
    expect(sources.items[1]!.epg).toBe("http://epg.xml");

    // 同名同址再次导入：url 唯一，更新而非新建
    const again = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        lives: [{ name: "导入直播组（改名）", url: "https://live-a.example.com/tv.txt" }],
      }),
    });
    const againBody = (await again.json()) as { livesImported: number };
    expect(againBody.livesImported).toBe(1);
    const after = (await (await req("/api/external-live-sources")).json()) as {
      items: Array<{ name: string }>;
    };
    expect(after.items).toHaveLength(2);
    expect(after.items.find((s) => s.name === "导入直播组（改名）")).toBeTruthy();
  });

  it("内置格式直播条目直接导入为频道组与频道", async () => {
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        builtinLiveGroups: [
          {
            name: "内置组",
            channels: [{ name: "内置频道", urls: ["http://a.example.com/in.m3u8$高清"] }],
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const lives = (await (await req("/api/lives")).json()) as {
      items: Array<{
        name: string;
        channels: Array<{ name: string; urls: Array<{ url: string; name?: string }> }>;
      }>;
    };
    const group = lives.items.find((g) => g.name === "内置组");
    expect(group).toBeTruthy();
    expect(group!.channels[0]!.urls).toEqual([
      { url: "http://a.example.com/in.m3u8", name: "高清" },
    ]);
  });

  it("解析器条目导入；重复跳过；overwrite 覆盖更新 name/type", async () => {
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        parses: [{ name: "导入解析器", type: 1, url: "https://p.example.com/jx.php" }],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { parsesImported: number; parsesUpdated: number };
    expect(body.parsesImported).toBe(1);
    expect(body.parsesUpdated).toBe(0);

    // 不带 overwrite：跳过
    const skipRes = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        parses: [{ name: "新名", type: 0, url: "https://p.example.com/jx.php" }],
      }),
    });
    const skipBody = (await skipRes.json()) as { parsesImported: number; skipped: string[] };
    expect(skipBody.parsesImported).toBe(0);
    expect(skipBody.skipped.some((s) => s.includes("解析器地址已存在"))).toBe(true);

    // 带 overwrite：更新 name/type
    const upRes = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        parses: [{ name: "新名", type: 2, url: "https://p.example.com/jx.php", overwrite: true }],
      }),
    });
    const upBody = (await upRes.json()) as { parsesUpdated: number };
    expect(upBody.parsesUpdated).toBe(1);

    const list = (await (await req("/api/parses")).json()) as {
      items: Array<{ name: string; type: number; url: string }>;
    };
    const updated = list.items.find((p) => p.url === "https://p.example.com/jx.php")!;
    expect(updated.name).toBe("新名");
    expect(updated.type).toBe(2);
  });

  it("spider jar 条目导入（票 25）：建池条目；重复跳过；overwrite 覆盖更新名称", async () => {
    const res = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        spiders: [{ name: "导入爬虫.jar", url: "https://s.example.com/spider.jar;md5;xyz" }],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { spidersImported: number; spidersUpdated: number };
    expect(body.spidersImported).toBe(1);
    expect(body.spidersUpdated).toBe(0);

    // 不带 overwrite：跳过
    const skipRes = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        spiders: [{ name: "新名.jar", url: "https://s.example.com/spider.jar;md5;xyz" }],
      }),
    });
    const skipBody = (await skipRes.json()) as { spidersImported: number; skipped: string[] };
    expect(skipBody.parsesImported === undefined || skipBody.parsesImported === 0).toBe(true);
    expect(skipBody.spidersImported).toBe(0);
    expect(skipBody.skipped.some((s) => s.includes("Jar 包地址已存在"))).toBe(true);

    // 带 overwrite：更新名称（url 匹配键不变，md5 后缀保留）
    const upRes = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        spiders: [
          { name: "新名.jar", url: "https://s.example.com/spider.jar;md5;xyz", overwrite: true },
        ],
      }),
    });
    const upBody = (await upRes.json()) as { spidersUpdated: number };
    expect(upBody.spidersUpdated).toBe(1);

    const pools = (await (await req("/api/settings-pools")).json()) as {
      spiderJars: Array<{ name: string; url: string }>;
    };
    const updated = pools.spiderJars.find((j) => j.url === "https://s.example.com/spider.jar")!;
    expect(updated).toBeTruthy();
    expect(updated.name).toBe("新名.jar");
  });

  it("只导直播/解析器时不需要 sites；全空仍然 400", async () => {
    const onlyLive = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({
        lives: [{ name: "纯直播组", url: "https://live-c.example.com/tv.txt" }],
      }),
    });
    expect(onlyLive.status).toBe(200);

    const bad = await req("/api/sites/import", {
      method: "POST",
      body: JSON.stringify({ sites: [], lives: [], parses: [] }),
    });
    expect(bad.status).toBe(400);
  });
});

describe("导入预览的站点归组", () => {
  it("按 host 命中站点时预览带 siteId/siteName，未命中保持 null", async () => {
    const { req: reqP } = await makeApp(async () => new Response(SAMPLE_CONFIG, { status: 200 }));
    await reqP("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host: "good.example.com", name: "预览目标站" }),
    });
    const res = await reqP("/api/sites/import/preview", {
      method: "POST",
      body: JSON.stringify({ url: "https://remote.example.com/config.json" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      sites: Array<{ name: string; siteId: number | null; siteName: string | null }>;
    };
    expect(body.sites.find((s) => s.name === "好站")!.siteName).toBe("预览目标站");
    expect(body.sites.find((s) => s.name === "爬虫源")!.siteName).toBeNull();
  });
});
