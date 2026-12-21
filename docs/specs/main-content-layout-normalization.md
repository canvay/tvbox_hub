# 规格：Main 内容区布局规范化

> 状态：已实现；2026-12-21 按当前实现修订（#154）。当前布局分类、容器与 Card 约定、`fixed` 例外、标题层级与页面清单以本文、ADR-0013 与 ADR-0014 为准。

## 问题陈述

管理端的布局壳在票 124–128 迁移到 shadcn-admin 视觉后，`PageShell` / `Main` 具备容器查询限宽（`@7xl/content:max-w-7xl`）与 `fixed` / `auto` 双模式，但 `<Main>` 内部的内容组织没有统一规范：页面标题与操作按钮塞在 `CardHeader` 内、间距与断点混用、两栏页各自拼网格，同类页面结构不一致。

初版规范按六类骨架落地后，页面又经历若干演进：`Profiles` / `LiveSubscriptions` 改为 chats 式主从布局并使用 `<PageShell fixed>`（ADR-0014）；`Settings` 与 `Parses` 改为左侧导航 + 右侧内容双栏；表格页去掉外层 `Card`，直接使用 `DataTableView`；详情页改用 `CollapsibleSection` + 分隔线分区；`Overview` KPI 改为 4 列并加入两张图表 `Card`；`Versions`、`LiveGroupDetail` 已移除。本文档同步到当前实现，避免维护者照旧文档写出冲突结构。

## 解决方案

`<Main>` 内容区按**六类现行布局**组织（概览 / 表格管理 / 卡片网格 / 侧栏导航双栏 / 详情页 / 主从对话双栏）；常规页面统一以 `<PageHeader>` 作为最前标题块，顶层内容块之间使用 `flex flex-col gap-4 sm:gap-6`，响应式断点以 `sm` / `lg` 为主；除 `Profiles` / `LiveSubscriptions` 使用 `<PageShell fixed>` 外，其余页面保持 `auto` 整页滚动与 `Main` 的限宽；表格页与详情页不再套 `Card`。

```
<PageShell>                        {/* 常规页面：auto 整页滚动 */}
  <PageHeader title description actions />
  <内容块 />                        {/* 表格 / 卡片网格 / 双栏 / 详情分区 */}
</PageShell>

<PageShell fixed>                  {/* 仅 Profiles / LiveSubscriptions（ADR-0014） */}
  <左列表列 h1 + ScrollArea /> + <右详情面板 常驻顶栏 + 内部滚动 />
</PageShell>
```

`Login` 不在 `<Main>` 内，独立使用居中 `Card max-w-sm`，不套 `PageShell`。

## 用户故事

1. 作为维护者，我希望同类页面有相同的内容骨架，以便新增页面时有明确样板可抄。
2. 作为开发者，我希望常规页面的标题与操作按钮统一由 `PageHeader` 承担，以便兑现 ADR-0011 的职责划分。
3. 作为管理员，我希望页面标题使用统一的 `text-2xl font-bold tracking-tight` 视觉，以便跨页观感一致。
4. 作为维护者，我希望常规页面保持 `auto` 整页滚动，只有主从编辑页使用 `fixed` 内部滚动，以便长内容不被截断且操作栏常驻。
5. 作为开发者，我希望响应式断点统一用 `sm` / `lg`，以便与参照物对照维护。
6. 作为开发者，我希望顶层纵向间距统一为 `gap-4 sm:gap-6`，以便页面密度一致。
7. 作为管理员，我希望表格页直接呈现带边框的表格与工具栏，不再被多余的外层卡片包住，以便内容区更宽、层级更少。
8. 作为管理员，我希望设置页与解析页用左侧导航切换分区，以便同页多分区时结构清晰。
9. 作为管理员，我希望方案页与直播方案页左边是列表、右边是详情/编辑面板，移动端点列表项后能全屏查看并返回，以便高效管理多个方案。
10. 作为维护者，我希望概览页以 4 列 KPI 卡片与两张分布图呈现核心数据，以便一屏内看到全貌。
11. 作为开发者，我希望标题层级约定明确（常规页 `PageHeader` 的 `h2`、主从页自写 `h1`、双栏页小标题 `h3`），以便后续调整无障碍结构时有据可依。
12. 作为维护者，我希望文档中的页面清单与路由一致，不再出现已删除的 `Versions` / `LiveGroupDetail`。

## 实现决策

### 页面分类与骨架

| 类别           | 页面                                                                                                                   | 骨架                                                                                                                                                |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| ① 概览         | Overview                                                                                                               | `PageHeader` + 服务端状态行 + KPI 卡 `grid gap-4 sm:grid-cols-2 lg:grid-cols-4`（`Card`）+ 分布图 `grid grid-cols-1 gap-4 lg:grid-cols-2`（`Card`） |
| ② 表格管理     | Sites / ResourceSites / ChannelGroups / LiveChannels / ExternalConfigs / ExternalLiveSources / PoolPage（spider-jars） | `PageHeader`（标题 + 描述 + 主操作）+ `DataTableView`（工具栏 + 表格 + 分页；边框由 `DataTableView` 提供，无外层 `Card`）                           |
| ③ 卡片网格     | PoolPage（wallpapers）                                                                                                 | `PageHeader` + `ul grid gap-4 sm:grid-cols-2 lg:grid-cols-3`（`WallpaperTile`）                                                                     |
| ④ 侧栏导航双栏 | Settings / Parses                                                                                                      | `PageHeader` + `Separator` + 左侧 sticky 导航（`lg:sticky lg:w-1/5`）+ 右侧内容（`h3 text-lg font-medium` 小标题 + 说明 + `Separator` + 内容）      |
| ⑤ 详情页       | ExternalConfigDetail（与 ExternalConfigs 共壳）/ ExternalLiveSourceDetail                                              | `PageHeader`（返回 / 更新）+ 元信息行 + `CollapsibleSection`（原文默认折叠）+ 解析结果分块；无 `Card`，靠边框 / `Separator` 分区                    |
| ⑥ 主从对话双栏 | Profiles / LiveSubscriptions                                                                                           | `<PageShell fixed>` + 左列表列（自写 `h1` + `ScrollArea`）+ 右详情面板（`bg-card` 顶栏常驻操作、内部滚动、移动端覆盖全屏），详见 ADR-0014           |

独立页面：`Login`（独立居中 `Card max-w-sm`，不使用 `PageShell`）。

### 页面清单（与路由对齐）

| 页面                     | 路由 / 入口                                                       | 类别                    |
| ------------------------ | ----------------------------------------------------------------- | ----------------------- |
| Overview                 | `#/overview`                                                      | ① 概览                  |
| ResourceSites            | `#/resourceSites`                                                 | ② 表格管理              |
| Sites                    | `#/sites`                                                         | ② 表格管理              |
| ChannelGroups            | `#/liveGroups`、`#/lives`（兼容）、`#/liveGroups/:id`（只读抽屉） | ② 表格管理              |
| LiveChannels             | `#/liveChannels`                                                  | ② 表格管理              |
| PoolPage（爬虫包）       | `#/spiderJars`                                                    | ② 表格管理              |
| PoolPage（壁纸）         | `#/wallpapers`                                                    | ③ 卡片网格              |
| Settings                 | `#/settings`                                                      | ④ 侧栏导航双栏          |
| Parses                   | `#/parses`、`#/flags`（兼容，落到「解析标记」）                   | ④ 侧栏导航双栏          |
| ExternalConfigs          | `#/external`                                                      | ② 表格管理              |
| ExternalConfigDetail     | `#/external/:id`（与 ExternalConfigs 共用 PageShell）             | ⑤ 详情页                |
| ExternalLiveSources      | `#/externalLiveSources`                                           | ② 表格管理              |
| ExternalLiveSourceDetail | `#/externalLiveSources/:id`                                       | ⑤ 详情页                |
| Profiles                 | `#/profiles`                                                      | ⑥ 主从对话双栏          |
| LiveSubscriptions        | `#/liveSubscriptions`、`#/liveSubscriptions/:id`                  | ⑥ 主从对话双栏          |
| Login                    | 未登录时独立渲染                                                  | 独立登录页（不在 Main） |

已移除页面：`Versions`、`LiveGroupDetail` 不再有路由；原「Flags」独立页并入 `Parses` 的「解析标记」分区。

### 标题归属与层级

- `PageHeader.title` / `description`：页面名称与一句话说明，渲染为 `h2 text-2xl font-bold tracking-tight`；页面内不再自写 `h1`。
- `PageHeader.actions`：全局主操作（添加、批量操作、刷新、导出等），主按钮用默认尺寸；批量操作的临时按钮仍用 `size="sm"`。
- 双栏页内部小标题：`h3 text-lg font-medium` + `text-sm text-muted-foreground` 说明，右侧可放分区主操作。
- 主从页（Profiles / LiveSubscriptions）：左列自写 `h1 text-2xl font-bold` 作为页面主标题，不使用 `PageHeader`；右面板顶栏标题为 `text-base font-semibold` 文本（非标题元素）；未选中占位标题为 `h2 text-xl font-semibold`。
- 预期：常规页面统一 `PageHeader`（`h2`），仅 chats 主从页用自写 `h1`；未来若统一为 `h1`，需同步修订 ADR-0013 与相关测试。

### 容器、Card 与双栏

- **表格页不套 `Card`**：`DataTableView` 自带 `rounded-md border`、工具栏、加载态、分页与空态；批量操作作为 children 渲染；页面根为 `bg-background`。
- **详情页不套 `Card`**：使用 `CollapsibleSection`（原文默认折叠）、`Separator`、`rounded-base border` 容器、`Alert` 组织内容；早期规划的 `DetailSection` 因 0 页面引用已在 #151 删除。
- **`Card` 适用场景有限**：仅 Overview 的 KPI / 图表卡与 Login 登录卡；新增页面默认不引入 `Card` 外框。
- **Settings / Parses 侧栏导航双栏**：`Separator` 下为 `flex flex-1 flex-col gap-4 lg:flex-row lg:gap-12`；左 `aside` 在 `lg` 下 `sticky`、宽度 `lg:w-1/5`，导航项用 `buttonVariants({ variant: "ghost" })`，当前项 `bg-muted`；右侧 `min-w-0 flex-1` 内含小标题、说明、`Separator` 与内容（Settings 表单 `max-w-xl`，Parses 解析标记表单 `max-w-sm` 或 `DataTableView`）。
- 侧栏导航两页的导航 markup 目前各自实现，未抽成共享组件；重复清理不在本规格范围。

### 滚动、间距与断点

- **滚动**：默认 `PageShell`（`auto`）整页滚动；`fixed` 仅 `Profiles` / `LiveSubscriptions`（`Main` 附加 `overflow-hidden`，页面内 `ScrollArea` + 右面板 `overflow-y-auto`，移动端右面板覆盖全屏并可返回）。`PageShell` 的 `fluid` 属性保留但当前未使用。
- **间距**：顶层内容块 `flex flex-col gap-4 sm:gap-6`；子块按语义用 `gap-2` / `gap-3` / `gap-4`；卡片内部间距不动。
- **断点**：以 `sm` / `lg` 为主；不再使用 `xl` / `2xl` 布局断点。

### 活跃共享模式

- 标题：`components/common/page-header.tsx`（PageHeader）。
- 主从布局：`components/common/master-detail-layout.tsx`（`MasterDetailLayout`：左列表可键盘选择、操作区焦点/触屏可见，右详情面板与移动端覆盖）；供 `Profiles` / `LiveSubscriptions` 共用。
- 表格：`components/data-table/`（`DataTableView`、`DataTableToolbar`、`DataTableRowActions`、`DataTableBulkActions`、`useDataTable` 等）；`DataTableToolbar` 承担搜索 / 筛选 / 列显示，早期规划的 `FilterBar` 已删除（#151）。
- 折叠 / 详情分区：`components/common/collapsible-section.tsx`。
- 状态：`StateEmpty` / `StateLoading` / `StateSpinner` / `StateError`（`states.tsx`）。
- 确认与反馈：`ConfirmDialog`、`notify`（sonner）。
- JSON 预览：`JsonViewThemed`。
- 状态标签：`status-badge.tsx`（`StatusBadge`、`HealthBadge`、`ExternalCheckBadge`、`ConnectivityBadge`、`ConnectivitySummaryBadge`、`SiteCheckBadge`、`ServerStatusBadge`）；健康状态文案与 tone 映射只保留 `HEALTH_STATUS_META` 一处。
- `FilterBar`、`DetailSection` 已在 #151 中删除。

## 测试决策

- 静态门禁：`pnpm --filter @tvbox-hub/admin build`、`build-storybook`、`pnpm test`。
- 回归门禁：既有 Playwright 旅程；标题文本断言按文案定位，不依赖 `h1`/`h2` 选择器。
- 视觉基线：按需更新截图基线；不新增测试框架。
- 文档对齐验收：ADR-0013 / ADR-0014 / 本文档 / GLOSSARY 的页面分类、卡片约定、`fixed` 例外、标题层级与页面清单互相一致，并覆盖当前全部带 `PageShell` 的页面。

## 范围外

- 布局壳（`PageShell` / `Main` / `Header` / `Sidebar`）源码与 token / 主题基座。
- `Login.tsx` 与 `components/ui/`、`components/common/` 的组件实现。
- 任何业务数据、API、路由、E2E 旅程步骤的改动。
- 表格页 Card 回归、侧栏导航抽取为共享组件、状态标签统一（#150）。
- 其他样式体检 issue（#149、#152、#153、#155–#158 等）。

## 进一步说明

- 权威决策：ADR-0013（布局分类、容器与标题层级）与 ADR-0014（chats 主从布局与 `PageShell fixed`）；本文档记录实现细则与页面清单。
- 初版（2026-12-19）的六类骨架中「表格管理用 `Card`」「主从双栏用 `1fr:4fr` 网格」「全站 `auto` 滚动」等约定已被本修订取代；历史实现见提交 `0f1dc14` 与后续 `e64fb4b`、`e3368ad`、`dfeba1d`、`5aa98c3`。
- 体检报告：`docs/audits/2026-12-21-style-audit.md`（H6 / #154）。
