# 16: 设置项池管理页

**What to build:** 新增「配置设置」页，管理三个设置项池：flags（字符串列表，增删）、wallpapers（名称+地址列表）、spider_jars（名称+地址列表，地址可含 md5 后缀约定）。池条目被方案引用时的行为：删除被引用条目前给出提示（引用它的方案将回退为不设置）。本票完成后：能在后台维护 flags/wallpaper/spider 池，并在方案编辑器中看到它们。

**Blocked by:** 13, 18

**Status:** ready-for-agent

- [x] 三个池的列表管理（增删改；flags 去重）
- [x] 删除被方案引用的条目时有引用提示（确认后方案侧引用自动清空）
- [x] seam 测试覆盖三池 CRUD 与引用清理

## Comments

- 2026-12-09 完成。服务端新增 routes/settings-pools.ts（`/api/settings-pools`，受登录保护）：GET 返回三池条目及其引用方案（供删除提示）；flags 支持增删改（value 全局唯一，重复 409，禁止空白字符）；wallpapers / spider-jars 支持增删改（名称+地址，地址校验 http(s)）。
- 引用清理由外键完成，无需手写清理：删除 flag → profile_flags 级联删除（方案自动不再包含）；删除壁纸/spider → profiles.wallpaper_id / spider_id 置 null（方案回退为不设置）。flags 改名按 id 关联，方案输出自动跟随新 value。
- Admin 新增「配置设置」页（导航在解析器与配置方案之间）：三张卡片各自带新增表单；条目行展示值/名称/地址与「被以下方案引用：…」或「未被方案引用」；编辑弹窗（flags 单字段，壁纸/spider 名称+地址）；删除确认 AlertDialog 突出引用方案并说明删除后果。
- 测试：新增 test/settings-pools.test.ts 5 用例（三池鉴权 401、flags 去重/改名/删除级联后输出清空、wallpapers/spider 引用与删除后输出回退、404）；全量 seam 98/98。E2E 新增 settings-pools-journey（三池新增→方案编辑器可见→引用方案提示→删除后引用清空），全量 16/16。
- 调试记录：sonner toast 的容器同样带 role=listitem，行定位需 scope 到 main，否则 strict mode violation（toast 与池条目同时命中）。
