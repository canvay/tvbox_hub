// E2E 测试夹具（端口 3198）：
// - /api.php/provide/vod → maccms 形状 JSON（检测"可达上游"）
// - /config.json         → TVBox 单仓配置（配置导入旅程的解析源）
// 由 playwright.config.ts 的 webServer 拉起，测试结束随进程退出。
import { createServer } from "node:http";

const MACMS_JSON = JSON.stringify({
  code: 1,
  msg: "数据列表",
  page: 1,
  pagecount: 1,
  limit: 20,
  total: 2,
  list: [],
  class: [],
});

const CONFIG_OBJECT = {
  // 票 25：解析子页的 spider 区块（相对路径按配置地址补全，md5 后缀保留）
  spider: "./spider/e2e导入爬虫.jar;md5;abc123",
  sites: [
    {
      key: "stub_import_a",
      name: "e2e导入站甲",
      type: 1,
      // 独占路径：避免与其他旅程用相同 api 而被判"已存在"跳过
      // （stub 对除 /config.json 外的任意路径都返回 maccms JSON）
      api: "http://localhost:3198/import-a.php/provide/vod",
      ext: "e2e-ext-value",
      searchable: 1,
    },
    {
      key: "stub_import_b",
      name: "e2e导入站乙",
      type: 1,
      api: "http://localhost:3198/api.php/provide/vod/",
      searchable: 1,
    },
    {
      // 故意非法的条目：解析时跳过并进 warnings
      key: "stub_bad",
      name: "e2e非法条目",
      type: 9,
      api: "not-a-url",
    },
  ],
  // 票 21：直播与解析器条目也参与解析导入
  // 命名与 lives-journey / parses-journey 自建的条目错开，避免同名冲突影响串行旅程
  lives: [
    { name: "e2e配置直播组", type: 0, url: "http://localhost:3198/live.txt" },
    {
      group: "e2e内置直播组",
      channels: [{ name: "e2e内置频道", urls: ["http://localhost:3198/ch.m3u8"] }],
    },
  ],
  parses: [{ name: "e2e导入解析器", type: 0, url: "http://localhost:3198/jx.php" }],
};

// 配置带注释（JSONC 风格），验证解析导入与「查看 JSON」都容忍注释
const CONFIG_JSON = `{\n// E2E 注释：TVBox 社区配置常带注释\n${JSON.stringify(CONFIG_OBJECT).slice(1)}`;

// Java 接口绑定旅程：自带 jar 优先、顶层全局 jar 回退（两者均有效）
const JAVA_CONFIG = JSON.stringify({
  spider: "http://localhost:3198/jars/global.jar;md5;globalmd5",
  sites: [
    {
      key: "java_own",
      name: "e2e自带jar接口",
      type: 3,
      api: "csp_E2EOwn",
      jar: "http://localhost:3198/jars/own.jar;md5;ownmd5",
    },
    { key: "java_global", name: "e2e顶层jar接口", type: 3, api: "csp_E2EGlobal" },
  ],
});

// 无效 Java 接口：既无自带 jar，配置也无顶层 spider
const JAVA_INVALID_CONFIG = JSON.stringify({
  sites: [{ key: "java_invalid", name: "e2e无效Java接口", type: 3, api: "csp_E2EInvalid" }],
});

createServer((req, res) => {
  const path = (req.url ?? "").split("?")[0];
  res.setHeader("Content-Type", "application/json");
  if (path === "/live.txt" || path === "/e2e-source.txt") {
    res.setHeader("Content-Type", "text/plain");
    res.end("e2e直播组,#genre#\ne2e外部频道,http://localhost:3198/stream.m3u8$高清\n");
    return;
  }
  if (path === "/fail.txt") {
    // 外部直播源健康状态：失败路径（HTTP 503），用于验证失效徽标与失败原因提示
    res.statusCode = 503;
    res.end("unavailable");
    return;
  }
  if (path === "/config.json") {
    res.end(CONFIG_JSON);
    return;
  }
  if (path === "/java-config.json") {
    res.end(JAVA_CONFIG);
    return;
  }
  if (path === "/java-invalid.json") {
    res.end(JAVA_INVALID_CONFIG);
    return;
  }
  res.end(MACMS_JSON);
}).listen(3198, () => {
  console.log("stub upstream listening on http://localhost:3198");
});
