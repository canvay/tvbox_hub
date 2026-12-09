# 21: 配置导入全类别解析与解析子页

**What to build:** `parseTvboxConfig` 只提取 sites 的缺陷补齐：解析结果同时提取 lives 与 parses，三类条目均可勾选导入。解析导入从弹窗改为「配置管理 → 外部配置源」页内的独立子页，结果全宽展示：只读、按类型分组折叠、表格呈现。spider/壁纸/flags 属于方案搭配，不导入（在方案里手动选）。

**Blocked by:** 20

**Status:** ready-for-agent

- [x] shared：`ParsedLiveEntry { name, url }`、`ParsedParseEntry { name, type, url }` 类型；`ParseConfigResult` 扩展为 `{ sites, lives, parses, warnings }`；`parseTvboxConfig` 提取 lives（name+url，按 url 批内去重）与 parses（name+url+type∈PARSE_TYPES，按 url 批内去重），非法条目跳过进 warnings
- [x] 预览端点：响应带 `lives`（含 `groupExists` 标记——同名直播分组是否已存在）、`parses`（含 `existing` 标记——库内同 url 解析器）
- [x] 导入端点 `/api/sites/import` 请求扩展可选 `lives` / `parses` 数组：直播条目 → 按组名复用已有分组（无则新建），组内建一条频道（urls=[地址]），同组内同地址频道去重跳过；解析器条目 → 新建，url 命中库内时带 `overwrite` 覆盖更新（更新 name/type）否则跳过；响应补 `livesImported` / `parsesImported` / `parsesUpdated`
- [x] 解析导入独立子页：URL 输入 + 解析、warnings/via 提示、三区块全宽展示、保存为外部源（可选动作）、导入所选；顶部与底部「返回列表」；入口不变（记录行内「导入」带入地址、「从地址导入」空地址进入），导入成功或返回回到列表
- [x] 预览条目只读：站点/直播/解析器条目均为只读展示；保留勾选框、已存在/测活徽章、行内测活按钮；无预览编辑代码
- [x] 按类型分组折叠：区块标题可点击（chevron 指示 + 条目数 + 已选数），默认全部展开；选择按索引记账，折叠不影响勾选
- [x] 解析结果表格化：站点区块列 = 选择/名称/类型/接口地址/标记（已存在 + 测活结果）/操作（测活）；直播区块列 = 选择/分组名/源地址/标记；解析器区块列 = 选择/名称/类型/地址/标记；复用站点管理页同款 Table 组件
- [x] 搜索过滤与全选/反选作用于全部区块；导入 toast 分类汇总（站点/更新站点/直播分组/解析器/更新解析器/跳过）
- [x] seam 测试：parse 提取 lives/parses 与 warnings、导入端点建组/建频道/分组复用/频道去重、解析器导入与覆盖更新
- [x] E2E：stub 配置补 lives/parses 条目，旅程覆盖外部源测活 → 子页解析（只读表格、折叠交互）→ 覆盖更新保分组 → 直播/解析器落库断言 → 从地址导入 + 保存外部源
- [x] 全量 seam 测试与 E2E 通过；admin 生产构建通过

## Comments

- 2026-12-09 与用户对齐（AskUserQuestion）：导入范围=站点+直播+解析器三类（spider/壁纸/flags 不导入）；直播条目落为「一组一频道」（组名=条目名，频道 urls=[TXT 源地址]），频道展开用「直播源」页已有的 TXT 导入；直播/解析器条目不做测活（简单可达性也不做）。
- 背景缺陷：票 08/20 的解析链路只处理 sites，TVBox 配置里的 lives/parses 被静默丢弃，用户反馈功能缺失后立项补齐。
- 2026-12-09 完成解析与导入链路：shared 扩展三类解析；预览端点补 lives/parses 的已存在标记；导入端点扩展直播（一组一频道、同名分组复用、频道去重）与解析器（新建/覆盖更新）。seam 110/110（import.test.ts 新增 3 用例 + 纯函数断言扩展）。
- 2026-12-09 解析预览改为独立子页：`ExternalConfigs` 以 `importView: string | null` 整页切换列表/子页，去掉弹窗的宽度与高度限制，三区块全宽展示；子页组件无 `open` prop 与重置 effect（每次进入全新挂载，状态天然重置）。E2E 16/16。
- 2026-12-10 预览只读化 + 分组折叠：移除预览中的名称/类型/地址输入框（不信任前端编辑，导入按解析原值提交，服务端仍做二次校验）；三区块标题栏可折叠（chevron + 条目数 + 已选数，折叠后仍显示已选概况）。
- 2026-12-10 解析结果表格化：三区块改用 `@/components/ui/table`（站点管理页同款），列结构见验收项；E2E 断言的文本与 aria-label 天然兼容表格结构，无需改写。
- E2E 命名避坑：stub 直播/解析器条目名与 lives-journey / parses-journey 自建条目错开（e2e配置直播组 / e2e导入解析器），否则串行旅程下同名分组 409、同名解析器两行触发 strict mode violation。
- 测试结果汇总：seam 110/110；E2E 16/16；admin 生产构建通过。
