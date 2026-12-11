// E2E 测试夹具（端口 3198）：
// - /api.php/provide/vod → maccms 形状 JSON（测活"可达上游"）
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
  lives: [{ name: "e2e配置直播组", type: 0, url: "http://localhost:3198/live.txt" }],
  parses: [{ name: "e2e导入解析器", type: 0, url: "http://localhost:3198/jx.php" }],
};

// 配置带注释（JSONC 风格），验证解析导入与「查看 JSON」都容忍注释
const CONFIG_JSON = `{\n// E2E 注释：TVBox 社区配置常带注释\n${JSON.stringify(CONFIG_OBJECT).slice(1)}`;

createServer((req, res) => {
  const path = (req.url ?? "").split("?")[0];
  res.setHeader("Content-Type", "application/json");
  if (path === "/config.json") {
    res.end(CONFIG_JSON);
    return;
  }
  res.end(MACMS_JSON);
}).listen(3198, () => {
  console.log("stub upstream listening on http://localhost:3198");
});
