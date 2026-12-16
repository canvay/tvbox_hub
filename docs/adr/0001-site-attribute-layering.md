# ADR-0001：站点属性分层——站点级默认 + 方案级覆盖

- 状态：Accepted
- 日期：2026-12-16
- 相关：站点管理、方案编辑器、配置输出

## 背景

`TVBox Site Configuration.md` 列出站点（`SourceBean`）可配置的全部属性。本仓库当前把它们中的大部分写死在输出函数里（`searchable/quickSearch/filterable` 恒为 1），或只在导入时解析后丢弃（`ext`/`jar`），其余（`hide`/`categories`/`style`/`playerUrl`/`playerType`/`clickSelector`）完全未落库。需要决定补全时把这些属性放在哪一层。

## 决策

按属性语义分两层：

1. **站点级属性**：`ext`、`jar`、`searchable`、`quickSearch`、`filterable`、`hide`、`categories`、`style`。它们描述「这个资源源本身如何工作」，随站点走，所有引用它的方案共用，在「添加/编辑站点」表单维护。
2. **方案级覆盖**：`playerType`、`playerUrl`、`clickSelector`。播放内核与嗅探往往因设备/场景而异，放在方案成员（`profile_sites`）上，同一站点可在不同方案有不同取值；未设置表示继承站点默认（无站点级播放字段，等价于不输出）。
3. **key 保持自动生成** `hub_<id>`，不开放自定义——修改 key 会使客户端缓存/收藏失效。

存储：站点属性落在 `sites` 表；方案级覆盖落在 `profile_sites` 的可空列，NULL = 不覆盖。输出时由 `renderRepoConfig` 合并后交给 `buildRepoConfig`。

## 理由

- 符合源池/方案正交模型：源固有属性不随方案复制，避免同一站点在多方案中维护多份。
- 播放设置是「配置给谁用」的决策，天然属方案层；放站点层会丧失同站多方案差异化的能力。
- 用可空列表达覆盖，未设置时不输出该字段，与 TVBox 客户端「缺省即用全局默认」语义一致。

## 后果

- `sites`、`profile_sites` 需加列（迁移 0017），shared 类型与输出函数需扩展。
- 老数据新列为默认值，输出行为保持不变（搜索开关仍为 1、hide 为 0）。
- 方案保存时需按成员整体下发覆盖；读写 `ProfileMembers` 增加 `siteOverrides`。
