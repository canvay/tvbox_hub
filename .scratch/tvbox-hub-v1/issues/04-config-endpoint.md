# 04: 单仓配置端点

**What to build:** TVBox 客户端填入固定地址 `/api/config/repo.json`，即加载到由后台启停站点动态生成的单仓配置 JSON（FongMi 系稳定加载；spider 留空、flags 默认值、wallpaper 可选）；后台可预览当前将输出的配置。本票完成后：项目生死线闭环首次打通——后台改，电视端立即生效，无需鉴权。TVBox 配置类型定义与生成逻辑以纯函数形式落在共享包。

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] `GET /api/config/repo.json` 无鉴权可访问，输出合法单仓配置（spec 故事 17–19）
- [ ] 配置仅包含启用站点，字段符合 FongMi 系兼容要求（searchable/quickSearch/filterable 等）
- [ ] 配置类型与生成逻辑为共享包纯函数（不碰网络与数据库）
- [ ] 后台提供配置预览视图
- [ ] seam 测试覆盖：空站点/混合类型/停用排除等场景的输出结构正确性
