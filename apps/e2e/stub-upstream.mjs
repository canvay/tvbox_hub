// E2E 测试夹具：模拟一个 maccms V10 采集 API 上游（端口 3198）。
// 测活旅程用它作为"可达上游"，避免测试依赖真实外网。
// 由 playwright.config.ts 的 webServer 拉起，测试结束随进程退出。
import { createServer } from "node:http";

createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      code: 1,
      msg: "数据列表",
      page: 1,
      pagecount: 1,
      limit: 20,
      total: 2,
      list: [],
      class: [],
    }),
  );
}).listen(3198, () => {
  console.log("stub upstream listening on http://localhost:3198");
});
