# TVBox Hub v1 — 配置维护中枢

Status: ready-for-agent

## Problem Statement

家里用 TVBox 看影视，配置接口一直靠网上找的公开合集——失效是常态，坏了只能四处找新接口换地址，遥控器上输入长 URL 又极其痛苦。家人打开电视经常面对"配置加载失败"，而没有任何一个自己可控、稳定、好维护的配置来源：没有地方集中管理自己验证过可用的源，没有手段提前知道哪些源已经失效，也没有一份属于自己的、地址固定不变、随改随生效的配置。

## Solution

自建一套**配置维护中枢**（本项目）：一个部署在家庭 Mac mini 上的服务，包含管理后台（Web UI，仅本人使用）和 API 服务端。

- 管理后台：集中维护影视源站点、直播源频道、解析器；定时与手动对源测活，一眼看出哪些已失效；一键生成 TVBox 单仓配置，带版本历史可回滚；可从现有公开接口 URL 一键导入站点
- API 服务端：向 TVBox 客户端输出一份**地址固定、无鉴权**的单仓配置 JSON——TVBox 只需填一次地址，此后后台的每次启停调整都即时生效
- 不存储、不分发任何视频文件；TVBox 客户端直连上游站点，本服务只做配置的维护与输出

## User Stories

**站点管理**

1. As 管理员，I want 添加一个影视源站点（名称、类型、接口 URL、备注），so that 它成为我配置的可选来源
2. As 管理员，I want 编辑已有站点的名称、URL、备注等信息，so that 上游变化时我能就地修正
3. As 管理员，I want 为站点选择类型（type 0 XML / 1 CMS JSON / 3 爬虫 / 4 JSON 扩展），so that 配置生成时 TVBox 能按正确协议接入
4. As 管理员，I want 启用/停用某个站点，so that 停用的站点不会出现在配置里但数据仍保留
5. As 管理员，I want 删除不再需要的站点，so that 列表保持干净
6. As 管理员，I want 按名称、类型、启停状态、健康状态筛选和排序站点列表，so that 源多了以后仍能快速定位

**源测活**

7. As 管理员，I want 手动触发单个站点的测活，so that 添加或修复一个源后立即知道它是否可用
8. As 管理员，I want 一键触发全部站点测活，so that 定期巡检不用逐个点
9. As 管理员，I want 服务端定时自动测活（默认每 6 小时，间隔可在后台调整），so that 源的腐坏能被及时发现而不是家人看不了才发现
10. As 管理员，I want 查看每个站点的历史测活记录（时间、结果、延迟），so that 能判断一个源是偶发抖动还是彻底死了
11. As 管理员，I want 站点列表上用颜色/标记直观显示健康状态（可用/失效/未测），so that 一眼看出哪些源出了问题
12. As 管理员，I want 测活失败只标记不自动删除站点，so that 偶发的网络误判不会让我丢掉配置

**配置生成与版本**

13. As 管理员，I want 一键生成当前的单仓配置 JSON，so that TVBox 加载的始终是我确认过的内容
14. As 管理员，I want 每次生成自动保存为一个版本快照，so that 改坏了有据可查
15. As 管理员，I want 查看任意历史版本的内容，so that 能对比"上次能用的时候"和现在的差异
16. As 管理员，I want 回滚到任意历史版本，so that 一次误操作能立刻恢复
17. As TVBox 客户端（家人使用），I want 通过一个固定不变的地址加载到最新配置，so that 后台怎么调整都不需要在电视上重新填地址
18. As 管理员，I want 生成的配置完整符合 TVBox 单仓格式（sites 各项含 searchable/quickSearch/filterable 等字段、flags 默认值、spider 留空、wallpaper 可选），so that 影视仓/OK影视等 FongMi 系客户端能稳定加载
19. As 管理员，I want 配置端点无需登录即可访问，so that TVBox 客户端（无法输账号密码）也能加载

**导入已有配置**

20. As 管理员，I want 粘贴一个现有公开接口的 URL 并解析出其 sites，so that 不用手动逐条录入别人维护的源
21. As 管理员，I want 导入前预览解析结果并勾选要导入的条目、自动跳过重复，so that 导入内容可控
22. As 管理员，I want 导入的站点自动完成一次测活，so that 新导入的源健康状态立即可见

**直播源管理**

23. As 管理员，I want 维护直播频道分组（对应 txt 的 `#genre#`），so that 频道按央视频道、卫视频道等组织
24. As 管理员，I want 为每个频道维护一个或多个播放地址（多地址容错切换），so that 某路源失效时 TVBox 自动切到备用
25. As 管理员，I want 以 txt 格式粘贴导入/导出直播源清单，so that 能与社区常用的直播源格式互通
26. As 管理员，I want 启停直播频道与分组，so that 配置的 lives 部分只包含我确认的内容

**解析器管理**

27. As 管理员，I want 维护解析器列表（名称、类型、URL），so that 需要解析的站点有配套的 parses 配置

**鉴权与部署**

28. As 管理员，I want 用用户名密码登录管理后台，so that 家庭内网里的其他设备无法随意改动配置
29. As 管理员，I want 会话过期后重新登录，so that 长期使用的安全性有基本保障
30. As 管理员，I want 用 docker compose 一键启动整套服务，so that Mac mini 上的部署和维护足够简单
31. As 管理员，I want SQLite 数据落在持久化 volume 里，so that 重建容器不会丢失所有维护成果

## Implementation Decisions

- **仓库结构**：pnpm workspace monorepo，`apps/server`（Hono）、`apps/admin`（React + Vite + Ant Design 5，界面中文）、`packages/shared`
- **共享层**：`packages/shared` 承载 TVBox 单仓配置的类型定义、配置生成纯函数、公开接口配置的解析纯函数、直播源 txt 格式的解析与序列化纯函数——不碰网络与数据库，前后端共用
- **服务端**：Hono + SQLite（Drizzle ORM）；单文件数据库，Docker volume 持久化
- **数据模型**：站点表（type 为通用枚举 0/1/3/4，为 v2 预留）、测活记录表、配置版本表、直播频道/分组表、解析器表
- **配置输出**：`GET /api/config/repo.json`，无鉴权，由后台启停的条目动态生成；地址固定不变
- **测活**：服务端内置定时任务（默认 6 小时，可配置）+ 手动触发；对 CMS 型源请求上游 `ac=list` 验证可用并记录延迟
- **缓存边界**：允许对上游 CMS 接口的 JSON 元数据做带 TTL 的缓存，仅用于测活与后台预览；服务端不代理、不分发视频流，TVBox 直连上游
- **鉴权**：单账号 + 用户名密码 + session cookie，仅保护管理后台与后台 API
- **部署**：单 Docker 镜像（arm64，Apple Silicon Mac mini），服务端托管 admin 构建产物，附 docker-compose.yml
- **路线预留**：v2 方向为自定义爬虫接口（type 4 JSON 扩展协议，爬虫逻辑跑在服务端），v1 仅保证站点 type 枚举可容纳，不实现任何爬虫逻辑
- 明确不做：maccms V10 聚合代理、多仓索引/方案（profile）维度、多用户体系、spider jar 托管
  - **2026-12-09 修订**：「多仓索引/方案维度」决策被用户需求推翻——需要按场景组合源（如儿童模式）并在 TVBox 上切换配置地址尝试；多仓索引仍不做（手动改地址切换已满足），方案（profile）维度正式引入，见下方「多方案配置（2026-12-09 增量）」

## Testing Decisions

- **Seam 一：服务端 Hono app 的 HTTP API 层**。测试通过 `app.request()` 发内存请求，不启动真实监听；数据库用独立初始化的内存 SQLite；上游站点行为用 fetch mock / 本地 stub 模拟
- 这条 seam 覆盖：站点 CRUD、测活（含定时触发的可测入口）、配置生成与版本回滚、配置导入解析、直播源 txt 解析/序列化、登录会话、无鉴权配置端点
- `packages/shared` 的纯函数随 seam 间接钉死，必要时用同一套 Vitest 直接单测（不算新增 seam）
- 好的测试只断言外部行为（HTTP 合约、输出 JSON 的结构正确性），不断言内部实现细节
- **Seam 二：浏览器端到端（Playwright）**（2026-12-07 经 grilling 修订，原「不开 E2E」决策正式推翻）：
  - 独立包 `apps/e2e`，仅 Chromium，不进入 `pnpm test` 快速回路（用 `pnpm test:e2e` 触发）
  - `webServer` 拉起**真实双服务**（vite dev + Hono 服务端，固定测试端口避免与开发端口冲突），服务端用临时 SQLite 文件 + 测试夹具凭据（写死在测试里的本地测试账号，与「真实凭据不硬编码」的规矩不冲突），测完即弃
  - 范围 = 关键用户旅程：v1 四条（登录成功 / 登录失败提示 / 退出登录 / 未登录守卫），此后每张票交付时补 1~2 条该票核心 UI 流程；不做全页面截图回归
  - 会话过期不在 E2E 覆盖（API seam 已钉死），服务端行为仍以 Seam 一为准
  - 运行时机：每张票交付时自动跑（并入「完成 = 测试绿」的定义）+ 随时手动触发
- 绿地项目，无既有测试先例；本 spec 即测试体系的开端

## Out of Scope

- v2 自定义爬虫接口（type 4 服务端爬虫）的任何实现
- maccms V10 聚合代理输出（`api.php/provide/vod`）
- 多仓索引（storeHouse）与配置方案（profile）维度
- 多用户、角色权限
- 直播频道的自动批量测速/测活（Guovin/iptv-api 式的自动采集校验）
- spider jar 托管、外网访问、HTTPS/域名

## 多方案配置（2026-12-09 增量）

经 grilling 确认的功能增量（归属 v1，spec 增补而非立 v2）：

- **方案形态**：默认方案接口名固定（`repo.json`/`live.txt`，电视端零感知）；自定义方案以 slug 命名（`/api/config/p/{slug}.json|.txt`），在 TVBox 上改配置地址切换。多仓索引不做
- **方案 = 成员关系表投影**：站点/直播频道/解析器数据单份（池），方案通过 `profile_sites`/`profile_live_channels`/`profile_parses` 决定组合；**按组添加 = 批量勾选**组内当前条目（组后续新增不自动进方案）；解析器不分组
- **站点分组**：新增 `site_groups` 表 + `sites.group_id`（可空 = 未分组），与直播分组结构对称
- **设置项入池按方案搭配**：`flag_items`/`wallpapers`/`spider_jars` 三池管理，方案中 flags 多选、wallpaper 单选、spider 单选；默认方案预置 flags = youku/qq/iqiyi/m3u8
- **版本管理保留并收窄**：仅默认方案，上限 10 个版本自动裁剪；自定义方案无版本历史
- **移除**：四处 `enabled` 字段（迁移时现有启用项自动进默认方案）；新增/导入条目不自动加入任何方案；池页启停开关移除
- **slug 规则**：小写字母/数字/连字符，1~32 字符，保留字 `repo`/`live` 禁用，全局唯一

## Further Notes

- **合规底线**：本项目仅家庭自用；不存储、不分发任何视频文件；只缓存上游接口的 JSON 元数据；README 需注明自用定位与免责说明
- 客户端兼容以 FongMi 系（影视仓/OK影视）为主，takagen99 老格式尽量兼容但不做保证；配置字段容错差异需以 1~2 个主流客户端实测为准
- 上游协议参考：苹果CMS V10 `provide/vod`（type 0/1 源）、TVBox 单仓 JSON 格式（见用户知识库 TVBox.md 笔记）
- 建议部署后先把生成的配置 URL 填入电视端 TVBox 验证一次完整闭环
