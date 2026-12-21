# ADR-0013：Main 内容区布局分类与容器约定

- 状态：Accepted（2026-12-21 修订：对齐当前实现，取代初版六类骨架中与现状不符的部分）
- 日期：2026-12-19（初版）；2026-12-21（修订）
- 相关：ADR-0011（布局壳）、ADR-0014（chats 主从布局与 PageShell fixed）、`docs/specs/main-content-layout-normalization.md`

管理端 `<Main>` 内部的内容组织按**六类现行布局**划分（概览 / 表格管理 / 卡片网格 / 侧栏导航双栏 / 详情页 / 主从对话双栏），页面清单与每类骨架见下表。常规页面统一以 `<PageHeader>` 作为最前标题块，顶层内容块使用 `gap-4 sm:gap-6` 节奏、响应式前缀以 `sm`/`lg` 为主；标题为 `PageHeader` 的 `h2 text-2xl font-bold tracking-tight`，标题栏主操作按钮用默认尺寸；除 `Profiles` / `LiveSubscriptions` 使用 `<PageShell fixed>` 的 chats 主从布局外，其余页面保持 `auto` 整页滚动与 `Main` 的 `@7xl/content:max-w-7xl` 限宽。

**修订记录**：初版（2026-12-19）按六类骨架描述（概览 / 表格管理 / 卡片网格 / 主从双栏 / 表单设置 / 详情），约定全站 `auto` 滚动、表格页与详情页用 `Card` 包裹。后续实现演进为：`Profiles` / `LiveSubscriptions` 改为 chats 主从布局并使用 `<PageShell fixed>`（ADR-0014）；`Settings` 与 `Parses` 改为左侧导航 + 右侧内容双栏；表格页去掉外层 `Card`，直接使用 `DataTableView`（自带边框）；详情页改用 `CollapsibleSection` + 分隔线分区；`Overview` KPI 改为 4 列并增加两张图表卡；`Versions`、`LiveGroupDetail` 已移除。本次修订以当前实现为准，初版细节仅作历史参考。标题字号在初版落地期间由紧凑字号（`text-base font-semibold`）经用户观感确认改为对齐参照物的 `text-2xl font-bold`，此次保留。

## 页面分类（现行）

| 类别           | 页面                                                                                                                   | 骨架 / 约定                                                                                                                                                                                                                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ① 概览         | Overview                                                                                                               | `PageShell(auto)` + `PageHeader` + 服务端状态行 + KPI 卡 `grid gap-4 sm:grid-cols-2 lg:grid-cols-4`（`Card`）+ 分布图 `grid grid-cols-1 gap-4 lg:grid-cols-2`（`Card`）                                                                                                                                      |
| ② 表格管理     | Sites / ResourceSites / ChannelGroups / LiveChannels / ExternalConfigs / ExternalLiveSources / PoolPage（spider-jars） | `PageShell(auto)` + `PageHeader`（标题 / 描述 / 主操作）+ `DataTableView`（工具栏 + 表格 + 分页，自带 `rounded-md border`；**无外层 `Card`**）                                                                                                                                                               |
| ③ 卡片网格     | PoolPage（wallpapers）                                                                                                 | `PageShell(auto)` + `PageHeader` + `ul grid gap-4 sm:grid-cols-2 lg:grid-cols-3`（`WallpaperTile`；无 `Card` 包裹）                                                                                                                                                                                          |
| ④ 侧栏导航双栏 | Settings / Parses                                                                                                      | `PageShell(auto)` + `PageHeader` + `Separator` + 左 sticky 导航（`lg:sticky lg:w-1/5`，当前项 `bg-muted`）+ 右内容（`min-w-0 flex-1`：`h3 text-lg font-medium` 小标题 + 说明 + `Separator` + 内容）                                                                                                          |
| ⑤ 详情页       | ExternalConfigDetail（与 ExternalConfigs 共用 `PageShell`）/ ExternalLiveSourceDetail                                  | `PageShell(auto)` + `PageHeader`（返回 / 更新）+ 元信息行 + `CollapsibleSection`（原文默认折叠）+ 解析结果分块；无 `Card`，靠边框 / `Separator` / `CollapsibleSection` 分区                                                                                                                                  |
| ⑥ 主从对话双栏 | Profiles / LiveSubscriptions                                                                                           | `<PageShell fixed>` + `MasterDetailLayout`（`components/common/master-detail-layout.tsx`）：左列表列（`w-full sm:w-56 lg:w-72`，自渲染 `h1 text-2xl font-bold`，可键盘选择的列表项 + `ScrollArea` 滚动）+ 右详情面板（`bg-card` 顶栏常驻操作、内部滚动、移动端覆盖全屏）；不使用 `PageHeader`，详见 ADR-0014 |

独立页面：`Login` 不在 `<Main>` 内，不使用 `PageShell`，以居中 `Card max-w-sm` 呈现。

## 容器与 Card 约定

- 常规页面顶层容器：`flex flex-col gap-4 sm:gap-6`（详情页、双栏页相同）；卡片内部间距不动。
- **表格页面不套 `Card`**：`DataTableView` 自己提供边框、工具栏、加载态、分页与空态；批量操作作为其 children 渲染。页面背景直接继承 `bg-background`。
- **详情页不使用 `Card`**：原文与解析结果使用 `CollapsibleSection`、`Separator`、`rounded-base border` 容器和 `Alert`；保持单列堆叠。
- **`Card` 仅用于**：Overview 的 KPI 统计卡与图表卡、Login 的登录卡。新增页面默认不引入 `Card` 外框，除非属于概览类统计卡或独立登录卡。
- **设置 / 解析双栏**：左导航 `lg:w-1/5`，右侧内容 `min-w-0 flex-1`，栏间距 `gap-4 lg:gap-12`；表单限宽 `max-w-xl`（Parses 标记表单 `max-w-sm`），不使用 `Card`。

## 标题层级

- **常规页面**：`PageHeader` 渲染页面标题，实现为 `<h2 class="text-2xl font-bold tracking-tight">`；页面内不再自写 `h1`。描述为 `text-sm text-muted-foreground`。
- **双栏页内部小标题**：`<h3 class="text-lg font-medium">` 配 `text-sm text-muted-foreground` 说明，标题右侧可放该分区主操作。
- **主从页（chats）**：左列自写 `<h1 class="text-2xl font-bold">` 作为页面主标题（不使用 `PageHeader`）；右面板顶栏标题为 `text-base font-semibold` 的文本（非标题元素）；未选中占位标题为 `h2 text-xl font-semibold`。
- **预期**：常规页面统一由 `PageHeader` 承担（`h2`）；只有 chats 主从页使用自写 `h1`。未来若要把 `PageHeader` 统一为 `h1`，需同步修订本节、`PageHeader` 实现与相关测试断言。

## 滚动与宽度

- 默认 `PageShell`（`auto`）：整页滚动，`Main` 提供 `px-4 py-6` 与 `@7xl/content:mx-auto @7xl/content:w-full @7xl/content:max-w-7xl` 限宽。
- `fixed` 例外：仅 `Profiles` 与 `LiveSubscriptions`（chats 主从布局，见 ADR-0014）。`Main` 附加 `overflow-hidden`，页面内部自行滚动（左列表 `ScrollArea` + 右面板 `overflow-y-auto`）；移动端详情面板覆盖全屏。其他页面不得使用 `fixed`。
- `PageShell` 的 `fluid` 属性保留用于关闭限宽，当前页面未使用。

## 间距与断点

- 顶层内容块：`flex flex-col gap-4 sm:gap-6`；小组件/子块按语义使用 `gap-2` / `gap-3` / `gap-4`。
- 响应式断点以 `sm` / `lg` 为主（`sm` 用于移动端到桌面布局切换，`lg` 用于多列布局）；不再使用 `xl` / `2xl` 布局断点。
- 页面主操作按钮用默认尺寸；批量操作的临时按钮用 `size="sm"`。

## 页面清单（与路由对齐）

| 页面                     | 路由 / 入口                                                       | 类别                                       |
| ------------------------ | ----------------------------------------------------------------- | ------------------------------------------ |
| Overview                 | `#/overview`                                                      | ① 概览                                     |
| ResourceSites            | `#/resourceSites`                                                 | ② 表格管理                                 |
| Sites                    | `#/sites`                                                         | ② 表格管理                                 |
| ChannelGroups            | `#/liveGroups`、`#/lives`（兼容）、`#/liveGroups/:id`（只读抽屉） | ② 表格管理                                 |
| LiveChannels             | `#/liveChannels`                                                  | ② 表格管理                                 |
| PoolPage（爬虫包）       | `#/spiderJars`                                                    | ② 表格管理                                 |
| PoolPage（壁纸）         | `#/wallpapers`                                                    | ③ 卡片网格                                 |
| Settings                 | `#/settings`                                                      | ④ 侧栏导航双栏                             |
| Parses                   | `#/parses`、`#/flags`（兼容，落到「解析标记」）                   | ④ 侧栏导航双栏                             |
| ExternalConfigs          | `#/external`                                                      | ② 表格管理                                 |
| ExternalConfigDetail     | `#/external/:id`（与 ExternalConfigs 共用 PageShell）             | ⑤ 详情页                                   |
| ExternalLiveSources      | `#/externalLiveSources`                                           | ② 表格管理                                 |
| ExternalLiveSourceDetail | `#/externalLiveSources/:id`                                       | ⑤ 详情页                                   |
| Profiles                 | `#/profiles`                                                      | ⑥ 主从对话双栏                             |
| LiveSubscriptions        | `#/liveSubscriptions`、`#/liveSubscriptions/:id`                  | ⑥ 主从对话双栏                             |
| Login                    | 未登录时独立渲染                                                  | 独立登录页（不在 Main 内，不用 PageShell） |

已移除页面：`Versions`、`LiveGroupDetail` 不再有路由；原「Flags」独立页并入 `Parses` 的「解析标记」分区。

## Considered Options

- **全盘照抄参照物页面**：标题改 `text-2xl`、内容区切 `fixed`、两栏改 7 栏。放弃——除 chats 外的页面长内容在固定高度下会被截断；标题尺寸采纳对齐参照物。
- **只改样式不动结构**：否决——同类页面仍无统一骨架，维护者无从判断该抄哪一页。
- **完全重做页面组件**：否决——业务差异大，抽象会泄漏业务语义，收益低于按类套骨架。
- **选六类骨架 + 保留紧凑与 auto**：初版采纳；2026-12-21 修订为上述六类现行分类，`fixed` 仅保留 chats 例外（ADR-0014）。

## Consequences

- 新增页面按六类对号入座；默认 `PageShell(auto)` + `PageHeader`（`h2`）；只有 chats 类页面可按 ADR-0014 使用 `fixed` 与自写 `h1`。
- 表格页直接使用 `DataTableView`，不再新增 `Card` 包裹。
- `Card` 仅用于概览统计/图表与登录页；详情页使用 `CollapsibleSection` / `Separator` / 边框容器。
- `Profiles` / `LiveSubscriptions` 的标题层级（`h1`）与其他页面（`h2`）不同，属于已确认的现状约定。
- 页面清单不再包含 `Versions`、`LiveGroupDetail`；后续文档与测试不应再引用。
