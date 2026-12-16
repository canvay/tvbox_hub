# ADR-0002：站点属性默认值、导入闭环与兼容

- 状态：Superseded by ADR-0003（站点/站点接口分层）
- 日期：2026-12-16
- 相关：站点导入、配置输出、数据迁移

## 背景

新增站点属性时，`sites` 表已有存量数据；配置导入链路（`parseTvboxConfig` → 预览 → 执行导入）此前只解析 `ext`/`jar` 却不落库，导致导入的爬虫源丢失关键参数。需要明确默认值与导入保留策略。

## 决策

1. **默认值**：`searchable/quickSearch/filterable` 默认 `1`，`hide` 默认 `0`，`categories` 默认不限制（不输出），`style` 默认无；这些均为方案级覆盖的继承值。其余站点文本字段（`ext`/`jar`）默认 NULL。输出时四个开关恒带值（保持旧行为），空值字段不输出。
2. **导入闭环**：`parseTvboxConfig` 只把 `ext`、站点自有 `jar`（保留 `;md5;hash` 后缀）解析进 `ParsedSiteEntry` 并落库。`categories`/`style` 与四个展示开关不随导入落库——它们属于方案层，保持默认值，需在方案编辑器中按成员设置。
3. **顶层 spider jar 不重复当站点属性**：顶层 `spider` 仍进方案 spider 池；站点 `jar` 只取站点自有的 `jar` 字段。`ParsedSiteEntry` 的 `jar`（站点自有、带后缀）与 `jarUrl`（预览展示的有效 jar，含全局回退）并存。
4. **覆盖更新不冲掉手动成果**：导入命中已存在站点且 `overwrite=true` 时，仍只更新 name/type/tags，不动站点属性。

## 理由

- 默认值保证升级后老站点输出逐字节不变，避免客户端行为突变。
- 导入闭环补齐 P0 缺口——爬虫源没有 `ext`/`jar` 往往直接不可用。
- 区分站点 jar 与全局 jar 避免把同一个 jar 同时写进顶层 `spider` 和每个站点，造成冗余。

## 后果

- `ParsedSiteEntry`/`parseTvboxConfig` 扩展；导入执行处读取并写入新字段。
- 导入预览的站点行会展示更多属性（可选后续优化）。
