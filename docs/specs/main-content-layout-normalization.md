# 规格：Main 内容区布局规范化

## 问题陈述

管理端的布局壳已在票 124–128 迁移到 shadcn-admin 视觉，`PageShell` / `Main` 本身已具备容器查询限宽（`@7xl/content:max-w-7xl`）与 `fixed`/`auto` 双模式。但 `<Main>` **内部**的内容组织没有统一规范：16 个带 Main 的页面全部裸用 `<PageShell>`（一律 `auto`），标题与操作按钮塞在 `<CardHeader>` 内（`PageHeader` 仅 Versions 使用，且嵌在 `CardContent` 内，与 ADR-0011「标题由页面自身的 PageHeader 承担」不符）；间距有 `gap-4`/`gap-5`/`gap-2.5` 多种写法；断点混用 `md`/`xl` 与参照物的 `sm`/`lg`；两栏页各自拼 `grid-cols-[minmax(0,1fr)_minmax(0,4fr)]`。结果是同类页面结构不一致、维护时无从判断该照哪一页抄。

本规格把参照物 `D:\Dev\Projects\shadcn-admin` 的 Main 内容区习俗固化为本地规范并按类落地，不改壳、不改 token、不改业务数据与 API。

## 解决方案

先逐条拷问确认（8 个歧义点已全部拍板，见「实现决策」），再把 `<Main>` 内容区归纳为 **6 类布局**（含新增的详情页类），把统一骨架落到全部 16 个页面：

```
<PageShell>
  <PageHeader title description actions />   {/* 统一提到最前 */}
  <内容块 />                                  {/* 按类别套用对应骨架 */}
</PageShell>
```

保持紧凑视觉与 `auto` 滚动，只统一**结构、间距节奏、响应式断点前缀**；不引入新组件、不改 `PageHeader` 实现、不切换 `fixed`。

## 用户故事

1. 作为维护者，我希望同类页面有相同的内容骨架，以便新增页面时有明确样板可抄。
2. 作为开发者，我希望标题与操作按钮统一由 `PageHeader` 承担，以便兑现 ADR-0011 的职责划分。
3. 作为维护者，我希望保留 tvbox 的紧凑字号，以便不推翻 ADR-0009/0012 的视觉基座。
4. 作为维护者，我希望页面继续整页滚动，以便 E2E 与长内容不被 `fixed` 截断。
5. 作为开发者，我希望断点统一用 `sm`/`lg`，以便与参照物对照维护。
6. 作为开发者，我希望纵向间距统一为 `gap-4 sm:gap-6`，以便页面密度一致。
7. 作为维护者，我希望两栏页保留现有比例，以便不做无收益的改动。
8. 作为维护者，我希望详情页有独立类别规范，以便多卡堆叠有统一节奏。
9. 作为维护者，我希望 Login 不在范围内，以便保持独立登录页形态。
10. 作为维护者，我希望每批独立构建与验收，以便定位问题到具体批次。
11. 作为维护者，我希望收到明确「开工」后才实现，以便设计先于实现。

## 实现决策（8 项拍板，均按默认）

1. **范围**：16 个带 `<PageShell>` 的页面全改；`Login.tsx` 无 Main，排除。
2. **标题块统一**：把标题/描述/操作从 `<CardHeader>` 提到 `<PageHeader>`，置于 Main 内容最前；标题移出后 Card 只保留筛选工具条与数据内容。
3. **标题字号**：初版按紧凑规范（`text-base font-semibold`）实现，实际观感后用户纠正为对齐参照物的 `text-2xl font-bold tracking-tight`；`PageHeader` 已按此更新。
4. **`fixed` 模式**：全部保持 `auto` 整页滚动，`<PageShell>` 维持无参数调用；不切 `fixed`、不引入内部滚动。

4a. **两侧留空与按钮尺寸（观感修正）**：`SidebarInset` 补 `@container/content`，使 `Main` 的 `@7xl/content:mx-auto max-w-7xl` 生效、宽屏两侧留空；标题栏主操作按钮去掉 `size="sm"` 用默认尺寸（`sm` 保留给批量操作的临时按钮），避免按钮过小。
5. **响应式断点**：布局类 `md:`/`xl:` 前缀改为 `sm:`/`lg:`；**只换前缀，不改列数**（避免连带改变每行列数）。
6. **间距节奏**：顶层内容块之间统一 `flex flex-col gap-4 sm:gap-6` 或 `space-y-4`；卡片内部间距不动。
7. **两栏网格**：保留 `grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,4fr)]`，不改成参照物的 7 栏比例。
8. **新增第 6 类详情页规范**：标题块 + 单/多 Card 纵向 `gap-4 sm:gap-6` + 长文本 `max-w-3xl`。

### 六类骨架

| 类别             | 页面                                                                                                  | 骨架                                                                                       |
| ---------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ① 概览           | Overview                                                                                              | PageHeader + KPI 卡 `grid gap-4 sm:grid-cols-2 lg:grid-cols-3`（列数不变）                 |
| ② 表格管理       | Sites / ResourceSites / ChannelGroups / Parses / LiveChannels / ExternalConfigs / ExternalLiveSources | PageHeader(标题+描述+主操作) + Card(筛选工具条 + Table + 分页)                             |
| ③ 卡片网格       | 暂无                                                                                                  | PageHeader + `grid gap-4 sm:grid-cols-2 lg:grid-cols-3`                                    |
| ④ 主从双栏       | Profiles / LiveSubscriptions                                                                          | PageHeader + `grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,4fr)]`，左 Card `self-start` |
| ⑤ 表单/设置      | Settings / PoolPage                                                                                   | PageHeader + 限宽 Card（`max-w-xl` / `max-w-3xl`），限宽不变                               |
| ⑥ 详情页（新增） | ExternalConfigDetail / ExternalLiveSourceDetail / LiveGroupDetail / Versions                          | PageHeader + 单/多 Card 纵向 `gap-4 sm:gap-6`，长文本 `max-w-3xl`                          |

### 标题归属约定

- `PageHeader.title` / `description`：页面名称与一句话说明。
- `PageHeader.actions`：全局主操作（添加、批量操作、刷新、导出等）。
- 留在 Card 内：按名称搜索、类型筛选、排序等**针对表格/列表的筛选工具条**。

## 测试决策

- 静态门禁：`pnpm --filter @tvbox-hub/admin build`、`build-storybook`、`pnpm test` 全绿。
- 回归门禁：既有 E2E 全绿；标题文本从 `h2` 移到 `PageHeader` 后 `getByText("频道分组", { exact: true })` 等文本断言仍应命中，不改用结构选择器。
- 视觉基线：`visual-baseline.spec.ts` 标题位置会变，随批更新截图基线。
- 不新增测试框架，沿用 Playwright 旅程 + Storybook。

## 范围外

- 布局壳（`PageShell` / `Main` / `Header` / `Sidebar`）与 token/主题基座。
- `Login.tsx` 与 `components/common/`、`components/ui/` 的组件实现。
- 任何业务数据、API、路由、E2E 旅程步骤的改动。
- `fixed` 模式与内部滚动改造、ConfigDrawer。
- 列数变更与两栏网格比例调整。

## 批次与子票

线性链：样板 → 表格类 → 详情/表单类 → 双栏类与收口；前一批不绿，后一批不开工。

1. **T1 样板与骨架落地**：Overview 按①样板改造，确立 PageHeader 归属与 `gap-4 sm:gap-6` 节奏；不改组件源码。
2. **T2 表格管理类**：Sites / ResourceSites / ChannelGroups / Parses / LiveChannels / ExternalConfigs / ExternalLiveSources 共 7 页。
3. **T3 详情与表单类**：ExternalConfigDetail / ExternalLiveSourceDetail / LiveGroupDetail / Versions / Settings / PoolPage 共 6 页。
4. **T4 双栏类与收口**：Profiles / LiveSubscriptions 共 2 页；更新视觉基线；跑全量门禁。

## 进一步说明

- 参照物只作习俗蓝本，不拷其页面源码；保留 tvbox 紧凑字号与自有 token。
- 规格确认后出子票；收到明确的「开工」指令才开始实现。
