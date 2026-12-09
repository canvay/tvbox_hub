# 10: 解析器管理

**What to build:** 管理员维护解析器列表（名称、类型、URL），启用的解析器进入配置输出的 parses 部分。本票完成后：需要解析的站点有配套 parses 配置。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 解析器 CRUD 可用（spec 故事 27）
- [x] 启用的解析器进入 `repo.json` 的 parses
- [x] CRUD 与 parses 输出有 seam 测试覆盖

## Comments

- 2026-12-09 完成。共享包 PARSE_TYPES/PARSE_TYPE_LABELS（type 0-4：Url/Json/聚合/嗅探/Json扩展嗅探）；parses 表（迁移 0005）；端点 /api/parses/*（校验沿用站点风格，url 允许 type 2 的 Serial/Demo 特殊值，POST 也接受 enabled 与站点一致）；repo.json 的 parses 仅含启用项、按 id 升序。后台「解析器」页与站点管理同构（表格+类型 Tag+启停+弹窗表单）。
- 测试：seam 74/74（CRUD 含特殊 url/校验矩阵/输出与停用排除）；E2E 14/14（解析器旅程：添加→配置输出→停用排除→删除）。
- 调试记录：解析器 POST 起初忽略 enabled 字段（与站点 POST 行为不一致），seam 测试抓住后补齐。
