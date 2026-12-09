# 16: 设置项池管理页

**What to build:** 新增「配置设置」页，管理三个设置项池：flags（字符串列表，增删）、wallpapers（名称+地址列表）、spider_jars（名称+地址列表，地址可含 md5 后缀约定）。池条目被方案引用时的行为：删除被引用条目前给出提示（引用它的方案将回退为不设置）。本票完成后：能在后台维护 flags/wallpaper/spider 池，并在方案编辑器中看到它们。

**Blocked by:** 13

**Status:** ready-for-agent

- [ ] 三个池的列表管理（增删改；flags 去重）
- [ ] 删除被方案引用的条目时有引用提示（确认后方案侧引用自动清空）
- [ ] seam 测试覆盖三池 CRUD 与引用清理
