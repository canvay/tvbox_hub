# 04: 单仓配置端点

**What to build:** TVBox 客户端填入固定地址 `/api/config/repo.json`，即加载到由后台启停站点动态生成的单仓配置 JSON（FongMi 系稳定加载；spider 留空、flags 默认值、wallpaper 可选）；后台可预览当前将输出的配置。本票完成后：项目生死线闭环首次打通——后台改，电视端立即生效，无需鉴权。TVBox 配置类型定义与生成逻辑以纯函数形式落在共享包。

**Blocked by:** 03

**Status:** ready-for-agent

- [x] `GET /api/config/repo.json` 无鉴权可访问，输出合法单仓配置（spec 故事 17–19）
- [x] 配置仅包含启用站点，字段符合 FongMi 系兼容要求（searchable/quickSearch/filterable 等）
- [x] 配置类型与生成逻辑为共享包纯函数（不碰网络与数据库）
- [x] 后台提供配置预览视图
- [x] seam 测试覆盖：空站点/混合类型/停用排除等场景的输出结构正确性

## Comments

- 2026-12-08 完成。共享包新增 TvboxRepoConfig/TvboxSite 等类型与 buildRepoConfig 纯函数（spider 留空、flags 用笔记事实标准 ["youku","qq","iqiyi","m3u8"]、key=hub_<id> 稳定唯一、按 id 升序）；服务端公开端点只查启用站点；后台新增「配置预览」页（JSON 预览 + 计数 + 一键复制填入地址）。lives/parses 形参已预留，票 09/10 直通。
- 测试：seam 32/32（新增 4 条：无鉴权/空站点/启停过滤与映射/排序稳定）；E2E 8/8（新增 2 条：端点无鉴权返回合法结构、添加站点后预览 JSON 含该站点）。调试记录：E2E 里 antd 的 <code> 地址元素与 JSON <pre> 撞 getByRole("code")，pre 加 data-testid 精确定位。
- 未做（按票界）：版本快照与回滚 = 票 06；wallpaper 设置项待后续需求。
