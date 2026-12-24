# 术语表

本项目文档、issue、ADR、代码注释统一使用下列术语；避免同义漂移。

## 站点与接口

- **真实站点（Site）**：互联网上的一个影视资源站，以 `host`（域名[:端口]，小写）为唯一身份；`name` 全局唯一并直接作为 TVBox 站点列表的展示名。持有健康状态与检测记录，并可指定一个默认接口。一个真实站点可下挂多个站点接口。
- **站点接口（Site interface）**：一条具体接入（库内 `sites` 表），含接口地址 `url`、接入类型、展示名 `name`、`ext` 与可选的 `siteId`；**Java 站点接口**另绑定一个 **Jar 包**。接口自身没有健康状态、不参与检测；是否进入某个方案由方案成员关系决定。
- **Java 站点接口（Java site interface）**：`spiderType=java` 的**站点接口**，其 `api` 为 Java 类名形态（如 `csp_` 前缀）。必须绑定一个 **Jar 包** 才算有效；绑定来源是接口自带的 jar 地址，或外部配置源配置顶层的全局 jar（导入时一并关联为 **Jar 包**）。两者皆无者为无效接口，不可导入。
  _Avoid_: java 类型接口、Java 爬虫接口
- **默认接口（Default interface）**：代表真实站点的接口。站点有多个接口时必须设置一个；有效默认接口为显式指定的 `defaultInterfaceId`，未设置时取创建最早（id 最小）的接口。**只有已上架的接口才能设为默认接口**，未上架接口的「设为默认」禁用并给原因，后端 `PUT /api/resource-sites/:id` 同步校验（否则 400）。**删除或下架默认接口均不会使站点自动下架**：单条 / 批量删除确认弹窗与单条 / 批量下架确认弹窗均提示「该接口已绑定为站点「X」的默认接口」（批量列出受影响站点，最多 3 个 +「等 N 个」），删除响应以 `defaultBoundSites` 返回受影响站点，解除关联不涉及此提示；**默认接口下架后站点保持原上架状态、不禁用站点添加**，添加站点时取该站点下其他已上架接口中 id 最小（创建最早）的一个。方案「按站点添加」时取该接口。
- **源池**：所有站点接口的集合，与「方案」正交。
- **host 解析**：js/python 脚本型爬虫从规则脚本解析 `host`；CMS JSON 等其他类型从接口 `url` 提取域名[:端口]。保存接口时按 host 命中站点即关联、未命中保持未关联；导入时按目标站 host 命中即关联，未命中则以该 host 为身份与展示名新建真实站点。

## 来源与上架状态

- **来源（Source）**：数据的取得身份，区分「管理员手动添加」与「从哪个外部源解析导入」（记录外部源标识与展示名）；与**添加时间**、**更新时间**一同记录。**存量数据的来源留空**，列表显示 `-`（`text-muted-foreground`，无悬停提示，与备注列原空值横线一致；存量空来源不显示成手动添加）；**来源字段可在编辑中修改（非只读）**。
- **上架 / 下架（Listing status）**：对数据是否经人工确认无误的整理状态，适用于**站点、站点接口、频道、频道组**；列表统一提供「上架状态」列，按 `listingStatus=listed|unlisted` 筛选，并可通过 `POST /api/<资源>/batch/listing-status`（`{ ids, listingStatus }`，返回 `updated / skipped / missing`）或编辑接口单条切换。**存量数据与新建条目（手动添加 / 导入）初始均默认下架**，需由管理员显式上架，只有上架过的数据才能在前端方案制作中配置；该限制**只做前端交互输入限制，配置输出不加后端门禁**——已在方案中的成员下架后**仍会输出**，需由管理员在方案中手动移除，下架 toast 明确该口径并提供「撤销」。前端不可选项目保持可见、禁用并挂原因徽标（「站点未上架」/「无已上架接口」/「未上架」/「频道组未上架」/「无已上架频道」）；选择频道组时校验组下至少有一个已上架频道；切换接口弹窗候选仅上架接口，当前已下架接口保留显示并标「当前接口 · 已下架」。外部直播源只记录来源，不设上架 / 下架；直播订阅、解析器、Jar 包、flags、壁纸本轮亦不设。详见 `docs/specs/v2.md`。
- **重复导入身份（Duplicate import identity）**：仅按地址类身份——**接口地址**（站点接口 `sites.url` / `api`）、**站点地址**（外部直播源订阅地址 `external_live_sources.url`）、**线路地址**（频道播放线路 `live_channels.urls[].url`，按地址本身精确比对、不含 `$线路名`）——采用**精确字符串比对**认定同一条数据，不做归一化（大小写、末尾斜杠、查询参数都算不同）；命中已有数据时跳过并给出提示（报新增 / 跳过数，明细含命中字段名、字段值与已有条目类型 / 名称 / id），不覆盖、不重复建条目，全量配置导入、外部直播源详情页导入与粘贴直播 txt 导入一致生效。**其余一律不做跳过**：解析器 / Jar 的「勾选后覆盖更新」、同名频道组「归并」、同名频道「合并新线路」（仅合并未命中的新线路）等保持既有行为。

## 方案与输出

- **方案（Profile）**：一份可独立输出的 TVBox 配置，由成员集合 + flags/壁纸/**Jar 包** 搭配组成，通过唯一 `slug` 对外提供配置地址。
- **方案成员（Profile member）**：站点接口/解析器与方案的关联，以及**方案直播成员**。同一真实站点最多只能有一个接口进入同一方案；成员接口带展示顺序（`sortOrder`），并可按成员携带播放/展示覆盖。方案不再直接持有直播频道。成员被下架后不会自动从方案移除，仍会照常输出，界面标「已下架、仍会输出」并提供一键移除。
- **方案直播成员（Profile live member）**：方案引用直播内容的统一条目，按 `kind` 分为**频道组**、**外部直播源**、**直播订阅**三类；三类成员共用一条有序列表，数组顺序即 `lives` 与 `live.txt` 的输出顺序。频道组内置展开、外部直播源写外链、直播订阅保留内置/外链二选一（见 ADR-0008）。
  _Avoid_: 直播频道成员、直接频道成员
- **站点属性（Site attribute）**：站点接口自身携带的 `ext` 字段，随接口走、所有引用它的方案共用，描述「怎么取」；Java 站点接口的 jar 改由绑定的 **Jar 包** 提供，不再是接口自有字段。
- **方案级展示/播放覆盖（Profile override）**：方案成员上逐项指定的客户端配置——分类白名单 `categories`、展示风格 `style`、四个展示开关（`searchable`/`quickSearch`/`filterable`/`hide`）与三个播放字段（`playerType`/`playerUrl`/`clickSelector`）。字段为空表示继承默认值（开关 1/1/1/0，其余不限制），不产生覆盖。编辑态表格中搜索相关列与菜单隐藏列按二态勾选直接编辑：未编辑过不写覆盖、保持默认值，编辑后写入显式是/否，不提供「恢复继承」入口。
- **展示名**：方案编辑器与生成的 `sites[].name` 中，接口有关联站点时取站点 `name`，未关联时取接口自身 `name`。
- **key**：接口在输出配置 `sites[]` 中的唯一标识，由 hub 生成（`hub_<接口 id>`），不开放自定义。

## 接入与检测

- **接入类型（Site type）**：接口的类型 `0` XML 采集、`1` CMS JSON、`3` 爬虫源、`4` JSON 扩展接口。
- **爬虫类型（Spider type）**：仅 `type=3` 有意义，引擎分类 `js`/`python`/`java`/`http`/`unknown`，按 `api` 形态推断，可手选覆盖。
- **扩展参数（ext）**：透传给爬虫/解析接口的扩展数据，通常为 JSON 字符串或地址。
- **Jar 包（Jar package）**：一份可被 TVBox 加载的 Java 爬虫 jar 文件，以 `url` 地址与可选 `md5` 校验值标识（md5 历史上附在地址的 `;md5;hash` 后缀中）。可被方案选为全局 spider，也可被 **Java 站点接口** 绑定；其「接口数量」等于绑定它的 **Java 站点接口** 数量。可对其 `url` 做地址检测：GET 2xx 即判定可请求到资源并记录耗时与失败原因，结果写入健康状态与最近一次检测结果，不保留历史；修改 `url` 后旧结果作废。
  _Avoid_: 站点 jar、spider jar、Spider jar 池
- **目标资源站（targetHosts）**：接口级探测为一条站点接口给出的候选资源站列表，每项含 `host`、可达性与探测耗时。type 0/1/4 取接口地址的 host；type 3 的 js/python 从规则脚本解析出全部疑似目标站（显式声明优先、URL 出现频次降序、排除脚本自身与代码托管/CDN、去重、最多 10 个），供用户选定其一作为接口所属资源站；java/http/unknown 无候选、判为不支持直接探测。
- **站点检测**：只对真实站点进行，探测其 `host` 连通性（不看状态码与响应内容）；v2 起仅支持手动单站点、批量、全部触发，不再有服务端定时检测调度。结果写入站点健康状态与检测记录；健康判定口径不变、不删检测历史。

## 外部配置源

- **外部配置源（External config source）**：原「外部数据源」的前端与文档术语（#213），仅改文案，不动 hash 路由 `#/external` `#/external/:id` 与后端实体名 `external-configs`；不与**外部直播源**混淆。
- **外部配置源详情页（External source detail）**：管理端整页视图（hash 路由 `#/external/:id`），展示某个外部配置源最近一次存档的配置原文（默认折叠、限高滚动）与从该原文解析出的站点/直播/解析器/**Jar 包** 分块；块内可批量导入。查看与解析只读快照、不联网，抓取仅由详情页「重新拉取」显式触发。

## 直播

- **频道（Channel）**：一条直播内容，以**频道名全局唯一**识别，持有多条**播放线路**，可归属**零到多个频道组**（多对多）。是否进入某个**直播订阅**由订阅与组的关系决定，不由频道自身携带。
- **播放线路（Play line）**：频道的一条播放地址，可带可选名称（TXT 中以 `地址$线路名` 表示，如高清/标清）；一个**频道**可持有多条线路做容错。
- **频道组（Channel group）**：一组**频道**的集合，可带**组密码**，以多对多方式加入**直播订阅**；TXT 中对应一条 `组名,#genre#` 分组行。删除频道组只解除其下频道的归属关联，不删除频道；同一频道可同时出现在多个组。**频道组与站点、站点接口、频道一样具有「上架 / 下架」状态**：存量默认下架，只有上架过的频道组才能在前端方案中配置；下架不影响已进方案的频道组继续输出（无后端门禁），需手动移除。频道组同时记录来源与添加/更新时间。
  _Avoid_: 分组、直播分组
  _页面名_: 频道分组——仅用于导航与页面标题；领域术语仍为频道组。
- **组密码（Group password）**：**频道组**的可选访问密码。TXT 中以 `组名_密码` 与组名拼合表达；导入时拆出为独立字段，输出时拼回。
- **直播订阅（Live subscription）**：若干**频道组**的有序集合，按唯一 `slug` 对外提供一个直播订阅地址，被**方案**引用。**方案**的 lives 既可按内置形式直接展开组与频道，也可只给出该订阅地址。
  _Avoid_: 直播订阅方案

## 外部直播

- **外部直播源（External live source）**：从外部配置的 lives 外部订阅项导入的实体，保存订阅地址与 `type`/`epg`/`playerType` 等属性；详情页进入即自动解析已存快照（只读、不联网），抓取仍靠显式「重新拉取」触发。可进一步在编辑态改名并勾选解析出的**频道**导入。
  _Avoid_: 外部直播管理页
- **直播源分类（Live source category）**：外部直播源的格式类别 `txt` / `m3u`，由最近一次抓取的快照自动识别（首行 `#EXTM3U` 为 m3u、否则 txt）并写回；无快照时未分类。用于列表筛选与展示，不参与频道导入与配置输出。
- **连通性检测（Connectivity check）**：对外部直播源的订阅地址做即时 GET 探测，2xx 即连通并记录耗时与失败原因；不解析内容、不改写快照。检测结果写入**外部直播源健康状态**与最近一次检测结果；不保留历史记录（与写入检测记录的**站点检测**不同）。列表「检测」与详情页「测试连通性」触发。
- **外部直播源健康状态（External live source health status）**：外部直播源的可用状态 `unknown` / `ok` / `failed` 与最近一次**连通性检测**结果（连通与否、延迟、失败原因、检测时间）。由显式检测写入，供列表「健康状态」列（「延迟」独立成列、默认隐藏）与健康状态筛选使用；不保留历史记录。

## 输出

- **单仓配置（Repo config）**：方案输出的 `sites`/`lives`/`parses`/`flags` 等字段集合，由 `buildRepoConfig` 纯函数生成。有效输出为空（方案无站点 / 直播 / 解析成员）时前端仅显示 persistent warning Alert「方案没有成员，输出为空配置」，**不回滚、不保留上一份可用配置**，也不阻断复制配置地址。
- **默认方案（Default profile）**：`slug='default'`，对外固定输出 `/api/config/repo.json` 与 `/api/config/live.txt`。

## 视觉规范与组件治理

- **视觉语言（slate，shadcn-admin 对齐）**：管理端现行配色照搬 shadcn-admin 的 slate 系 OKLCH 精确色值——`:root` 浅色、`.dark` 深色按 `background → card → popover` 三层亮度递进，不再使用原「锌灰极简」色值；圆角 `--radius: 0.25rem`、14px system-ui 字体栈、紧凑尺寸与 outline 焦点环保留。由 ADR-0009 建立 token / CLI 治理，ADR-0010 修订配色与背景令牌（见 ADR-0009、ADR-0010）。
  _Avoid_: 锌灰极简、中性灰自定义色板
- **设计 token（Design token）**：集中定义间距（4px 刻度）、字号/行高、圆角、阴影、层级与语义色的 CSS 变量；组件只引用 token，不硬编码色值或间距。调主题只改 token 定义处。图表色 `--chart-1`～`--chart-5` 在浅色与深色主题均为蓝 / 青色系（#213，避开红橙），组件经 `--color-chart-*` 引用。
- **UI 组件层（`components/ui/`）**：`apps/admin/src/components/ui/` 下的标准组件，由 shadcn CLI 独占管理（`components.json` + `add`），不手写；本地自定义变体通过 smart-merge 保留。story 文件集中在 `apps/admin/src/stories/`，不与组件实现同目录，CLI 无需例外规则。
  _Avoid_: 手写 shadcn 组件、手抄组件
- **业务共享层（`components/common/`）**：跨页面复用的自建共享组件，与 `components/ui/` 物理隔离，避免被 CLI `add` 覆盖。当前活跃：`PageHeader`、`CollapsibleSection`、`MasterDetailLayout`（chats 主从布局，供 `Profiles` / `LiveSubscriptions` 共用）、`StateEmpty` / `StateLoading` / `StateSpinner` / `StateError`、`ConfirmDialog`、`notify`、`JsonViewThemed`、`StatusBadge` 系列状态标签（`HealthBadge` / `ExternalCheckBadge` / `ConnectivityBadge` / `ConnectivitySummaryBadge` / `SiteCheckBadge` / `ServerStatusBadge` / `ListingStatusBadge`），上架状态列、筛选与批量操作共享 `data-identity-columns.tsx` 与 `listing-status.tsx`；表格封装位于 `components/data-table/`（`DataTableView`、`DataTableToolbar`、`DataTableRowActions`、`DataTableBulkActions`、`useDataTable`、`columnWidth`、`arrayFilterFn`、`searchFieldsFilterFn` 等）。`columnWidth.name` 统一为 180px（`w-45 min-w-45 max-w-45`，含 `LiveSubscriptions` 树形名称列），`columnWidth.address` 统一为 `min-w-64 max-w-0`（最小 256px 并吸收剩余宽度，页面不内联 `min-w-64`），`columnWidth.owner` 为 ≤180px（`w-44 max-w-45`）；表格整体超宽时勾选列、名称列左 sticky 固定、操作列右 sticky 固定，其余列随 `DataTableView` 的 `overflow-x-auto` 容器横向滚动（固定列带不透明背景与正确层级，名称列左偏移等于勾选列宽度 40px）；「延迟」列通过 `defaultColumnVisibility` 默认隐藏，视图菜单开启后紧邻「健康状态」右侧；影视接口页「所属站点」与爬虫包页 md5 列默认隐藏、视图菜单可开启（#213）；ResourceSites 检测记录内嵌表同为「更新时间 / 健康状态 / 延迟（默认隐藏）/ 原因」统一口径并提供健康状态筛选（#194 事项 49）。`FilterBar`、`DetailSection` 已因 0 页面引用移除（#151）。健康 / 可达 / 连通 / 服务端状态与上架 / 下架状态等标签的文案与 tone 映射集中在 `components/common/status-badge-meta.ts`，徽标组件集中在 `components/common/status-badge.tsx`（上架状态与健康状态分列展示，列名为「上架状态」与「健康状态」）。
- **页面骨架模式**：跨页统一的内容结构约定（见 ADR-0013、ADR-0014）——常规页面为 `PageShell(auto)` + `PageHeader`（`h2`），按六类布局组织（概览 / 表格管理 / 卡片网格 / 侧栏导航双栏 / 详情页 / 主从对话双栏）；表格页直接 `DataTableView`，详情页用 `CollapsibleSection` + 分隔线；`Profiles` / `LiveSubscriptions` 为 chats 主从布局（`PageShell fixed`，左列自写 `h1` + 右详情面板）；`Card` 仅用于概览统计/图表卡与 `Login` 登录卡。反馈统一 `sonner`、危险操作统一 `alert-dialog`。
- **主从对话布局（chats）**：`Profiles` 与 `LiveSubscriptions` 专用的主从双栏骨架，由 `MasterDetailLayout` 实现——左列为可键盘操作的列表（`ScrollArea`）与页面 `h1`，右列为带 `bg-card` 顶栏和常驻操作按钮的详情/编辑面板，两列各自内部滚动，移动端选中后详情面板覆盖全屏并可返回。仅此两页使用 `<PageShell fixed>`，见 ADR-0014。_Avoid_: 主从双栏（指旧 `1fr:4fr` 网格约定）
- **组件目录（Storybook）**：`apps/admin` 内用 `@storybook/react-vite` 搭建的组件浏览器，story 集中在 `apps/admin/src/stories/`（镜像 `ui/` 与 `common/` 结构），覆盖对应组件，作为 ADR-0009 的可视化补充；仅本地脚本、不接 CI/部署，不替代 Playwright 端到端回归。
- **布局壳（Layout shell）**：管理端的外层结构——侧栏、顶栏、命令面板与响应式抽屉，由 `components/layout/` 组合；以 `D:\Dev\Projects\shadcn-admin` 为蓝本，保留 hash 路由与 ADR-0010 的 slate token（见 ADR-0011）。_Avoid_: 页面骨架模式（那是页面内部的内容结构，不是外层壳）
- **页面外壳（PageShell）**：`components/layout/` 内的组合组件，统一渲染顶栏（SidebarTrigger + 搜索 + 主题切换）与内容区；15 个 Main 页面通过 13 个 `PageShell` 入口包装（`PoolPage` 复用为壁纸 / 爬虫包两页，`ExternalConfigDetail` 挂在 `ExternalConfigs` 壳内），`Login` 独立不使用。顶栏不含面包屑与页面标题，标题由页面自身的 `PageHeader` 承担（`Profiles` / `LiveSubscriptions` 按 ADR-0014 自写 `h1`）；`fixed` 仅用于这两个主从页，其余使用 `auto` 整页滚动。
