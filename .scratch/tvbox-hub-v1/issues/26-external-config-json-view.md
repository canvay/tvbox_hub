# 26: 外部源支持查看配置 JSON

**What to build:** 外部配置源列表每行增加「查看 JSON」：经服务端抓取该地址的配置原文（复用 fetchConfigText 的镜像回退），用 JSON 树查看器展示（与方案页 JSON 弹窗同款）。配置不是 JSON（如直播 TXT）时回退为原文展示。

**Blocked by:** 19

**Status:** ready-for-agent

- [x] 服务端：`POST /api/external-configs/:id/raw`——按记录地址抓取配置原文，返回 `{ text, via }`；抓取失败 502 带原因；复用 fetchConfigText（gh-proxy 回退）
- [x] 前端：外部源行操作新增「查看 JSON」弹窗——标题带记录名，展示输出地址与 via 来源标签，`@uiw/react-json-view` 渲染（默认全展开，与方案页一致）；非 JSON 内容回退为 `<pre>` 原文
- [x] openapi：新增端点文档
- [x] seam 测试：stub 抓取返回配置原文，断言端点返回 text 与 via；抓取失败返回 502
- [x] E2E：旅程中点「查看 JSON」断言树中可见 stub 配置的站点名
- [x] 全量 seam 测试与 E2E 通过；admin 生产构建通过

## Comments

- 2026-12-11 用户提出：外部源也需要支持 json 查看。与方案页「查看 JSON」同款交互；区别是外部源的地址来自记录且可能被墙，必须经服务端抓取（前端直连会有 CORS 与可达性问题），故新增 raw 端点而不是前端直接 fetch。
- 超大配置（MB 级）全展开可能卡顿；家庭规模的实际源最大 61KB，先不做阈值折叠，遇到再调。
- 2026-12-11 完成。raw 端点与地址级测活共用 fetchConfigText（含镜像回退）；前端弹窗与方案页 JSON 弹窗同款，非 JSON 回退原文（截断 20KB）。
- 测试结果：seam 118/118（新增 raw 端点用例：原文与 via、404、502）；E2E 17/17（旅程增补查看 JSON 弹窗与站点名断言）；admin 构建通过。
