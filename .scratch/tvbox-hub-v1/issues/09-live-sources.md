# 09: 直播源管理

**What to build:** 管理员维护直播频道分组（对应 txt 的 `#genre#`）与频道（可挂多个播放地址容错切换），支持 txt 格式导入导出，启停频道与分组；启用的内容进入配置输出的 lives 部分。本票完成后：直播源自己可控，与社区 txt 格式互通。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 分组、频道、多地址的维护 UI 完整可用（spec 故事 23、24）
- [x] txt 格式导入导出（共享包序列化/解析纯函数；spec 故事 25）
- [x] 频道与分组可启停（spec 故事 26）
- [x] 启用的分组/频道进入 `repo.json` 的 lives
- [x] txt 解析/序列化与 lives 输出有 seam 测试覆盖

## Comments

- 2026-12-09 完成。关键设计：TVBox 的 lives 指向 txt **URL** 而非内嵌频道——新增公开端点 `GET /api/config/live.txt`（白名单精确路径），`repo.json` 的 lives 条目自动指向它（按请求 origin 推导，仅当有启用频道时才输出 lives）。共享包 parseLiveTxt/serializeLiveTxt：`分组名,#genre#` / `频道名,url1#url2`、同分组同名频道多行合并地址（社区惯例）、非法行进 warnings；序列化往返一致。
- 数据：live_groups + live_channels（迁移 0004，分组删除级联频道；urls 存 JSON 数组）。端点 /api/lives/*：分组与频道 CRUD、import-txt（同名分组归并、同频道地址合并去重）、export-txt（含停用，备份用）。
- 后台「直播源」页：左分组右频道双栏、启停开关、频道地址多行编辑、TXT 导入/导出弹窗。
- 测试：seam 71/71（纯函数 3 + CRUD/导入归并/启停输出/repo.json lives/导出/级联 6）；E2E 13/13（直播旅程全链路）。
- 调试记录：antd 两字按钮空格坑第四次（弹窗 footer「导 入」）；List 双栏布局下用 `.ant-list-item` hasText 限定左侧列表避免 strict mode 冲突。
