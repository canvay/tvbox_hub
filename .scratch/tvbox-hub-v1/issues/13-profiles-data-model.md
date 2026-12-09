# 13: 多方案数据模型与迁移

**What to build:** 引入方案（profile）数据模型：profiles 表（含 slug）、三张成员关系表（方案↔站点/直播频道/解析器）、site_groups 站点分组、三个设置项池（flag_items/wallpapers/spider_jars）；移除站点/直播分组/频道/解析器四处的 enabled 字段，迁移时现有启用条目自动进默认方案（slug 固定 default，预置 flags youku/qq/iqiyi/m3u8）。本票完成后：数据层为多方案就绪，现有功能（除配置输出外）不回归。

**Blocked by:** 10

**Status:** ready-for-agent

- [x] profiles/成员关系表/site_groups/设置项池建表（迁移 0006），默认方案种子数据
- [x] 四处 enabled 字段删除；配置输出暂由默认方案成员关系驱动（对外行为不变：repo.json/live.txt 仍输出原启用条目）
- [x] site CRUD 支持分组归属（site_groups + group_id 可空）；直播分组沿用现有表
- [x] 解析器/直播的成员关系迁移正确（原启用项 ∈ 默认方案）
- [x] seam 测试：迁移种子、成员关系增删、配置输出仍绿（现有用例改造后不回归）

## Comments

- 2026-12-09 完成。迁移拆三步规避 drizzle-kit 交互式重命名确认（0006 新表 / 0007 删列+手工种子 / 0008 sites.group_id）；0007 种子在删列前执行：默认方案（slug=default）+ flags 池预置（youku/qq/iqiyi/m3u8）+ 原 enabled=1 条目进成员关系（直播频道要求所在分组同启用）。
- 服务端：membership.ts（默认方案成员读写，GET/PUT /api/profiles/default/members，set-replace 语义）；repo.json/live.txt 改成员驱动（分组由频道成员派生）；planRollback 重写为 id 集合三参签名（existing/current/version → add/remove/missing）；回滚=恢复默认方案成员集合（回滚前自动快照保留）。UI：三池页启停开关移除（方案编辑器在票 15）。
- 测试：seam 79/79（成员读写/级联消失/按组筛选/flags 预置/回滚新语义）；E2E 14/14（五个旅程改成员语义，page.request 带登录 cookie 操作成员端点）。
- 调试记录：① drizzle-kit 非交互环境遇列改名歧义直接报错——拆成"只加表/只删列/只加列"三个无歧义迁移；② page.evaluate 在浏览器执行，闭包变量不可用需内联；③ PUT 部分更新不提供 groupId 不得清空（旧 remark/portalUrl 的 wipe 语义是历史约定，UI 全量表单提交所以未暴露）。
