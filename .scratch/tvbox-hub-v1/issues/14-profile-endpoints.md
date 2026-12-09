# 14: 方案输出端点与鉴权白名单

**What to build:** 每个方案有自己的配置输出：默认方案保持固定地址（`/api/config/repo.json` + `/api/config/live.txt`，电视端零感知）；自定义方案按 slug 输出 `/api/config/p/{slug}.json|.txt`（成员站点/直播/解析器 + 按方案搭配的 flags/wallpaper/spider）；鉴权白名单动态化（`/api/config/p/` 前缀公开 + 现有两精确路径）。方案管理 CRUD（创建/改名/slug 校验/删除）。本票完成后：创建一个自定义方案、勾选成员，用 curl 就能拿到与默认方案不同的配置 JSON。

**Blocked by:** 13

**Status:** ready-for-agent

- [ ] 方案 CRUD：slug 规则校验（小写字母/数字/连字符 1~32、保留字 repo/live 禁用、全局唯一）、默认方案不可删
- [ ] 自定义方案输出端点（json + txt），内容 = 成员关系 + 该方案的 flags 多选/wallpaper 单选/spider 单选
- [ ] 默认方案输出行为与迁移前完全一致（URL、字段、顺序）
- [ ] 白名单：`/api/config/p/` 前缀公开；方案管理端点仍受登录保护
- [ ] seam 测试：slug 校验矩阵、默认方案 URL 不变、自定义方案输出结构与成员一致性、未授权 401
