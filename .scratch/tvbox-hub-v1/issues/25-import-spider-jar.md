# 25: 外部源解析补 spider jar 条目

**What to build:** 票 21 的全类别解析漏了 spider jar——TVBox 配置顶层的 `spider` 字段被静默丢弃。补齐：解析、预览标记、导入（落到 Spider Jar 池）、解析子页第四个展示区块。与直播/解析器一致：不做测活。

**Blocked by:** 21

**Status:** ready-for-agent

- [x] shared：`ParsedSpiderEntry { name, url }`；`ParseConfigResult` 增加 `spiders`；`parseTvboxConfig` 提取顶层 `spider` 字段——按逗号拆多 jar，分号后缀（`;md5;hash`）保留在 url 里（池的约定是"地址可带 md5 后缀"），名称取 URL 路径末段文件名，非法/重复进 warnings
- [x] 预览端点：响应增加 `spiders`（含 `existing` 标记——池内同 url 已存在）
- [x] 导入端点：请求接受可选 `spiders` 数组 `{name, url, overwrite?}`——url 命中池内时带 overwrite 覆盖更新名称否则跳过，未命中新建；响应补 `spidersImported` / `spidersUpdated`；空选择校验纳入 spiders
- [x] 解析子页第四区块：Spider jar 表格（选择/名称/地址/标记），可折叠、参与搜索过滤与全选/反选，默认勾选非重复条目；导入 toast 汇总补充 spider 计数
- [x] seam 测试：spider 解析（md5 后缀保留、多 jar 拆分、去重、warnings）、导入建池条目/批内去重/覆盖更新
- [x] E2E：stub 配置补 spider 字段，旅程覆盖预览区块可见 → 导入 → Spider Jar 页落库断言
- [x] openapi：preview/import 端点文档补 spiders 字段
- [x] spider 相对路径支持：`parseTvboxConfig` 接受 `options.baseUrl`，非 http(s) 的 spider 段（如 qist 的 `./jar/fan.txt;md5;…`）按配置源地址补全为绝对地址（与 TVBox 客户端同语义）；无 baseUrl 或补全后仍非 http(s) 则跳过并警告
- [x] 全量 seam 测试与 E2E 通过；admin 生产构建通过

## Comments

- 2026-12-11 用户提出：解析外部源时也需要解析出 spider jar。票 21 对齐时只定了三类（站点/直播/解析器），spider 属方案搭配被排除；实际使用中社区配置的 spider 应一并收进池，此处纠正。
- spider 在 TVBox 配置中是顶层字符串（如 `https://…jar;md5;hash`），没有名称字段——名称从 URL 文件名派生；`;md5;hash` 后缀是池既有约定的一部分，原样保留进 url。
- 导入语义与解析器一致：url 是匹配键，overwrite 才覆盖更新（只更新名称）；不测活。
- 2026-12-11 完成。实现要点：文件名派生不用 `new URL().pathname`（非 ASCII 会被百分号编码），改按 `/` 字符串截取并剥掉查询串；openapi 的 preview 响应 required 补 spiders、import 请求/描述同步；stub 的 spider 地址用中文文件名恰好覆盖了编码问题（E2E 抓出首版 bug 后修复）。
- 2026-12-11 追加（用户实测 qist 源反馈）：spider 字段可以是**相对路径**（`./jar/fan.txt;md5;…`，TVBox 按配置文件地址补全）。`parseTvboxConfig(text, { baseUrl })` 由 preview 与外部源测活传入配置源地址；补全结果存绝对地址；pathname 解码回可读形态（`new URL().href` 会把非 ASCII 百分号编码）。用 maoystv（绝对地址）与 qist（相对地址）两个真实配置验证通过。
- 测试结果：seam 117/117（import.test.ts 新增 spider 导入用例 + 纯函数断言扩展 + 相对路径补全用例）；E2E 17/17（stub 的 spider 改为相对路径覆盖补全链路）；admin 构建与服务端 tsc 通过。
