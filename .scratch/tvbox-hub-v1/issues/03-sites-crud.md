# 03: 站点管理 CRUD

**What to build:** 管理员能在后台添加、编辑、启用/停用、删除影视源站点（名称、类型 0/1/3/4、接口 URL、备注），按名称/类型/启停/健康状态筛选排序，数据持久化到 SQLite。本票完成后：站点列表完整可用，为配置输出和测活备好数据。

**Blocked by:** 02

**Status:** ready-for-agent

- [x] 站点 CRUD 全流程可用（spec 故事 1–6），type 为通用枚举 0/1/3/4
- [x] 列表支持筛选与排序（名称、类型、启停、健康）
- [x] 停用站点数据保留，仅不出现在后续配置输出中
- [x] 站点表结构落地 SQLite（Drizzle 迁移）
- [x] CRUD 与筛选有 seam 测试覆盖

## Comments

- 2026-12-07 完成。服务端：sites 表 + drizzle 迁移（启动时自动执行）、CRUD 路由（校验：名称 ≤100 字、URL 须 http(s)、备注 ≤500 字、type ∈ 0/1/3/4）、列表筛选（search/type/enabled/health）与排序（sort/order，SQLite 码点排序）。health 字段本票建列（恒为 unknown），票 05 测活写入。后台：站点管理页（表格+筛选栏+新增/编辑弹窗+删除 Popconfirm+启停 Switch），导航接 Menu。
- 测试：seam 28/28（新增 11 条：CRUD/校验/筛选排序/鉴权边界）；E2E 6/6（新增 2 条站点旅程）。调试记录：① SQLite ORDER BY 为码点序非拼音序，测试预期按此修正；② AntD Select 有默认值时内部 input 被 selection-item 遮挡，E2E 旅程直接用默认类型。
- 2026-12-08 增补：站点增加「官网地址」（portal_url 列 + 迁移 0001，DTO/校验/表单/列表列全链路），10 个已导入站点回填了核验过的官网地址。调试记录：DB_PATH 相对路径统一按仓库根 resolve（join→resolve 修复了 E2E 绝对路径被拼接的 bug）；一次性数据修复脚本已用毕删除，保留可复用的 import-cms-sites.mjs。
