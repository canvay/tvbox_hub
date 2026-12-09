# 13: 多方案数据模型与迁移

**What to build:** 引入方案（profile）数据模型：profiles 表（含 slug）、三张成员关系表（方案↔站点/直播频道/解析器）、site_groups 站点分组、三个设置项池（flag_items/wallpapers/spider_jars）；移除站点/直播分组/频道/解析器四处的 enabled 字段，迁移时现有启用条目自动进默认方案（slug 固定 default，预置 flags youku/qq/iqiyi/m3u8）。本票完成后：数据层为多方案就绪，现有功能（除配置输出外）不回归。

**Blocked by:** 10

**Status:** ready-for-agent

- [ ] profiles/成员关系表/site_groups/设置项池建表（迁移 0006），默认方案种子数据
- [ ] 四处 enabled 字段删除；配置输出暂由默认方案成员关系驱动（对外行为不变：repo.json/live.txt 仍输出原启用条目）
- [ ] site CRUD 支持分组归属（site_groups + group_id 可空）；直播分组沿用现有表
- [ ] 解析器/直播的成员关系迁移正确（原启用项 ∈ 默认方案）
- [ ] seam 测试：迁移种子、成员关系增删、配置输出仍绿（现有用例改造后 74/74 不回归）
