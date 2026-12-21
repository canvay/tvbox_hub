# 管理端样式体检报告（apps/admin）

- 日期：2026-12-21
- 范围：`apps/admin` 的页面、组件、样式与主题 token（`apps/admin/src`）
- 依据规格与决策：
  - `docs/specs/visual-design-system.md`
  - `docs/specs/theme-token-foundation.md`
  - `docs/specs/ui-components-shadcn-alignment.md`
  - `docs/specs/layout-shell-migration.md`
  - `docs/specs/main-content-layout-normalization.md`
  - ADR-0009 ~ ADR-0013（`docs/adr/`）
- 方法：静态代码审查 + 规范条款对照 + `pnpm check` 基线确认（静态检查当时全部通过）。未启动浏览器做逐页像素级对照。

## 总体结论

设计 token 底座、配色纪律和基础组件治理总体健康：OKLCH 令牌、`background → card → popover` 层级、sidebar 别名、暗色模式约定均按 ADR-0010 实现，没有遗留 `bg-surface`，危险操作、toast 与 Dialog 标题也基本统一。

问题主要集中在四类：

1. **共享规范没有真正落地**：表单 Field 规范、StatusBadge / HealthBadge、FilterBar / DetailSection、StateLoading 等只实现了一部分或完全未接入。
2. **交互与可访问性细节不一致**：提交按钮缺 pending、错误文案手写且无 `aria-invalid`、主从列表用 `<li onClick>` 导致键盘 / 触屏不可用。
3. **规范文档落后于实现**：主从 chats 布局、`PageShell fixed`、去掉 Card 容器、设置页 / 解析页双栏侧导航等后续改动未同步到 ADR / spec。
4. **少量硬编码与魔法数**：唯一硬编码颜色是 Overview 图表的 `#888888`，另有 `space-y-*`、`md:/xl:` 断点和多处 `text-[10px]`、`max-h-[26rem]` 等。

---

## 一、高优先级

### H1. 表单字段与校验样式未统一

规范（`visual-design-system.md` 交互与样式规则）要求表单使用 `FieldGroup + Field`，校验使用 `data-invalid + aria-invalid`。实际只有 `Settings.tsx` 采用这套写法：

- `apps/admin/src/pages/Settings.tsx:105-146` 是唯一使用 `FieldGroup / Field / FieldLabel / FieldError` 的地方。
- 其余 11 个页面共约 **56 处** `<Label>` + `<Input>` 手写组合，未走 Field：`Sites.tsx:582-796`、`ResourceSites.tsx:512-560`、`ChannelGroups.tsx:597-630`、`ExternalConfigs.tsx:412-460`、`ExternalLiveSources.tsx:480-550`、`LiveChannels.tsx:301-340`、`LiveSubscriptions.tsx:1013-1482`、`Parses.tsx:411-465`、`PoolPage.tsx:430-484`、`Profiles.tsx:1382-1604`、`Login.tsx:75-96`。
- 错误提示约 **20 处**手写 `<p className="text-xs text-danger">`：`ChannelGroups.tsx:619,920`、`ExternalLiveSources.tsx:545`、`LiveChannels.tsx:332`、`LiveSubscriptions.tsx:1010,1302,1474`、`Parses.tsx:457`、`Profiles.tsx:1596`、`ResourceSites.tsx:531,542`、`Sites.tsx:596,748`、`Login.tsx:82,93,96`、`resource-site-drawer.tsx:506,519` 等；仅 `Settings` 设置了 `aria-invalid`。

影响：跨页表单视觉与反馈不一致；错误字段没有红框 / 无障碍语义，读屏无法感知校验失败。

建议：先定统一表单字段模板再分批迁移，错误统一用 `FieldError`，输入框统一设 `aria-invalid`。

### H2. 状态标签体系没有落地

- `components/common/status-badge.tsx` 的 `HealthBadge` 仅在 `ExternalLiveSources.tsx:262` 使用 1 次；`StatusBadge` 没有任何页面直接使用。
- 健康状态映射被重复实现：
  - `pages/ResourceSites.tsx:42-46` 的 `HEALTH_LABELS`
  - `components/resource-site-drawer.tsx:28-32` 的 `HEALTH_LABELS`
  - 两者与 `status-badge.tsx` 的 `HEALTH_TONE` 完全重复。
- 其他状态各自手写 `<Badge variant=...>`：
  - `ExternalConfigs.tsx:348`（可达/失败）
  - `ExternalLiveSourceDetail.tsx:560,575`（连通/不通）
  - `components/parsed-blocks.tsx:475,477`（可用/无效）
  - `Overview.tsx:150,158`（正常/异常）

影响：同类“健康 / 连通性”状态在不同页面的文案与视觉语义不统一；改状态配色需要改多处。

建议：扩展 `StatusBadge` / `HealthBadge` 为通用状态映射（或新增 `CheckStateBadge`），替换手写 Badge，并删除重复的 `HEALTH_LABELS`。

### H3. 共享组件闲置，不满足验收标准

视觉规范验收要求 `components/common/` 共享模式“至少被两个以上页面实际复用”。实际：

- `components/common/filter-bar.tsx`（FilterBar）：**0 页面引用**，仅 `stories/common/filter-bar.stories.tsx` 引用；列表页实际使用 `components/data-table/toolbar.tsx` 的 `DataTableToolbar`，存在两套“筛选栏”概念。
- `components/common/detail-section.tsx`（DetailSection / DetailField）：**0 页面引用**，仅 Storybook 引用；详情页实际使用 `CollapsibleSection` 或裸布局。
- `StatusBadge` 直接引用为 0（见 H2）。

建议：明确处理方向——FilterBar 并入 DataTableToolbar 或删除；详情页接入 DetailSection 或删除该组件；并在 ADR / spec 中明确“当前活跃共享模式”清单。保留僵尸组件只会增加维护负担。

### H4. 加载态与提交态不统一，部分表单缺少 pending 保护

- `components/data-table/data-table-view.tsx:93` 表格加载用 `<Spinner text="加载中..." />`，与 ADR-0009“表格加载 → StateLoading”的约定不一致；`StateLoading` 目前只在 `ExternalConfigDetail.tsx:163`、`Overview.tsx:147` 使用。
- 只有 `Settings.tsx:143-145` 和 `components/common/confirm-dialog.tsx:51-54` 使用 `Spinner + disabled`。大量弹窗提交按钮只写 `<Button type="submit">确定</Button>`，没有任何 pending / disabled 状态，而提交 handler 是异步的：
  - `ChannelGroups.tsx:129` / `:625`
  - `ExternalLiveSources.tsx:144` / `:550`
  - `LiveChannels.tsx:90` / `:338`
  - `LiveSubscriptions.tsx:541` / `:990`、`:577` / `:1479`
  - `Parses.tsx:114` / `:463`
  - `Profiles.tsx:920` / `:1601`
  - `ExternalConfigs.tsx:457`、`PoolPage.tsx:482`、`ResourceSites.tsx:558`、`Sites.tsx:792` 有 `disabled` 但无 Spinner。
- `Login.tsx:100-102` 用文案“登录中…”替换而非 Spinner；`ExternalLiveSourceDetail.tsx:804` 批量检测也是文案替换。

影响：跨页反馈不一致，部分表单可被重复点击提交。

建议：统一 `Spinner + disabled`（可抽一个提交按钮或按规范约定），对高暴露表单加 pending guard 防重复提交。

### H5. 主从列表项不可键盘操作（可访问性）

`Profiles.tsx:1083-1091` 与 `LiveSubscriptions.tsx:904-912` 用 `<li onClick={...}>` 作为可选择列表行：

- 没有 `role` / `tabIndex` / `onKeyDown`，键盘无法聚焦或 Enter / Space 选择；
- 行内悬停操作区是 `opacity-0 group-hover:opacity-100`，触屏和键盘焦点看不到删除按钮；
- 两页的主从布局（左侧 `w-full sm:w-56 lg:w-72 2xl:w-80` 列表 + 右侧详情面板 + 移动端覆盖层）几乎逐行复制，建议抽取共享的主从布局 / 列表项组件。

### H6. 规范文档与实现漂移（需要决策）

ADR-0013 与 `main-content-layout-normalization.md` 描述的是早期六类骨架，后续提交没有同步：

| 规范约定                                                                   | 当前实现                                                                                                                           |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 16 页全部 `PageShell` 保持 `auto` 整页滚动                                 | `Profiles.tsx:1621`、`LiveSubscriptions.tsx:1529` 使用 `<PageShell fixed>`（chats 主从布局）                                       |
| 表格页 `PageHeader + Card(工具栏 + Table + 分页)`；详情页单 / 多 Card 堆叠 | 页面几乎不再使用 `Card`（只有 `Login.tsx`、`Overview.tsx` 用），表格页直接 `DataTableView`，详情页用 `CollapsibleSection` + 分隔线 |
| `Settings` 属限宽 Card；`Parses` 属表格管理类                              | 两页都改成左侧导航 + 右侧内容双栏（`Settings.tsx:76-97`、`Parses.tsx:288-320`，两处导航 markup 重复）                              |
| ① 概览 KPI `lg:grid-cols-3`                                                | `Overview.tsx` 使用 `lg:grid-cols-4`                                                                                               |
| 页面清单含 `Versions`、`LiveGroupDetail`                                   | 当前路由已无这两页（共 15 页 + Login）                                                                                             |
| 标题由 `PageHeader` 统一承担（`h2`）                                       | `Profiles.tsx:1058`、`LiveSubscriptions.tsx:875` 自写 `h1`                                                                         |

建议：chats 布局和设置页双栏是后续明确实现的作品，优先**修订 ADR-0013 与视觉规范**，记录新的页面类别、容器约定和 `fixed` 例外；同时明确“表格页是否还需要 Card 外框”。不要让后续维护者照文档抄出冲突实现。

---

## 二、中优先级（视觉细节与规则违反）

### M1. 图表硬编码颜色与魔法数（唯一硬编码颜色）

- `pages/Overview.tsx:267,273`：`stroke="#888888"`，全仓除白名单外唯一硬编码颜色，违反 ADR-0010 grep 验收。
- 同一图表还有 `h-[280px]`（`:259`）、`height={280}`、`fontSize={12}`、`borderRadius: 8`、`fontSize: 12` 等魔法数；空态是手写居中 div，而非 `StateEmpty`。
- 建议使用 `var(--muted-foreground)`，并考虑 `--chart-*` 与 token 化的图表配置。

### M2. 残留 `space-y-*`

规范要求“无 `space-x-*` / `space-y-*`，用 flex gap-*”，共 5 处：

- `Profiles.tsx:1361,1365`
- `LiveSubscriptions.tsx:1189,1193`
- `Overview.tsx:228`（`flex flex-row ... space-y-0 pb-2`）

### M3. 断点前缀不一致

规范约定布局使用 `sm` / `lg`，实际仍有：

- `Profiles.tsx:1000`：`md:grid-cols-2`
- `LiveSubscriptions.tsx:1011`：`md:grid-cols-2`、`:1079`：`md:col-span-2`
- `Profiles.tsx:1055`、`LiveSubscriptions.tsx:872`：`2xl:w-80`（超出约定断点）
- 壳层 `components/search.tsx:17` 仍用 `md:flex-none ... xl:w-64`（壳层，可单独判断）

### M4. 零散魔法数值

- 低于 token 下限字号 `text-[10px]`：`components/search.tsx:29`、`components/site-icon.tsx:23`；`components/ui/sonner.tsx` 还有 `toastOptions.style.fontSize: "13px"`（字号 token 只有 12/14/16）。
- `size-[1.2rem]`：`components/theme-switch.tsx:24-25`。
- 弹窗 / 代码块高度与宽度魔法数：
  - `max-h-[26rem]`：`ExternalConfigDetail.tsx:230,242`、`ExternalLiveSourceDetail.tsx:678`
  - `max-h-[32rem]`：`parsed-blocks.tsx:981,1028,1077`
  - `max-h-[60vh]`：`LiveChannels.tsx:353`；`max-h-[65vh]`：`wallpaper-preview-dialog.tsx:20,24`；`max-h-[85vh]`：`Profiles.tsx:1386`、`Sites.tsx:582`
  - `w-[min(92vw,40rem)]` / `44rem`：`ChannelGroups.tsx:633,969`
  - `inset-e-[0.3rem] top-[0.3rem]`：`search.tsx:29`
- 等宽高未用 `size-*`：`components/layout/nav-user.tsx:36,58` 的 `h-8 w-8`。

建议：定义少量布局常量（如代码块最大高度、移动端弹窗宽度），CSS 侧走 token，别在页面里散落魔法数。

### M5. 空态不统一

- `DataTableView` 兜底空态是纯字符串 `"暂无数据"`（`components/data-table/data-table-view.tsx:125`），未用 `StateEmpty`。
- 抽屉 / 选择器 / 折叠区仍有手写小空态未走 `Empty` / `StateEmpty`：`LiveSubscriptions.tsx:1103`、`components/profile-editor/wallpaper-editor.tsx:117`、`components/sortable-list.tsx:29`、`components/tag-multi-filter.tsx:55`、`components/profile-editor/site-members-editor.tsx:685`、`components/resource-site-drawer.tsx:559`、`Overview.tsx:259`。
- 可考虑给 `StateEmpty` 加 compact 变体供面板内使用。

### M6. Token 定义缺口

- `apps/admin/src/styles/theme.css:149` 的 `--color-destructive-foreground` 映射到 `var(--destructive-foreground)`，但 `:root` / `.dark` 从未定义 `--destructive-foreground`（潜在坏 token）。
- `--z-overlay` / `--z-popover` / `--z-toast`（`theme.css:57-59`）只出现在 `tokens.stories.tsx`，未映射进 `@theme inline`，源码里全部直接写 `z-50` / `z-10`。
- `styles/index.css:76` 的 `faded-bottom` 使用 `rounded-b-2xl`，而圆角体系只定义到 `xl`；该 utility 当前未见使用。

### M7. 其他一致性细节

- `PageHeader` 描述缺失：`Sites.tsx:527`、`ResourceSites.tsx:456`、`ExternalConfigDetail.tsx:187` 只有标题和操作，其余页面多数有 description。
- 规范“2–7 个选项用 ToggleGroup”尚未落地：例如 `Profiles.tsx:1403-1411` 的“继承/是/否”三选一、`Profiles.tsx:1470` 风格选择、`ExternalLiveSources.tsx:528` 播放类型（5 项）仍用 Select；`ToggleGroup` 与 `InputGroup` 组件目前零使用。
- 视觉回归保障缺口：`apps/e2e/tests/visual-baseline.spec.ts` 目前只断言 `main` 可见，截图基线已临时移除（文件头注释说明），样式回归没有自动守卫。

---

## 已确认合规项

- 除 `Overview.tsx` 的 `#888888` 外，组件和页面没有硬编码颜色；白名单使用符合 ADR-0010（`bg-black/50` 遮罩、`text-white` 破坏性前景、shadcn `dark:` 变体）。
- `theme-switch.tsx:24-25` 的 `dark:` 只是明暗图标显隐切换，不是颜色覆盖，属于可接受边界用法。
- 全站无 `bg-surface` 残留；主题变量为全量 OKLCH，背景三层、sidebar 别名、深色 token 均与 ADR-0010 一致。
- 抽查的 Dialog / Sheet（约 30 处）均有 `DialogTitle` / `SheetTitle`；无 `window.confirm`；页面层没有直接调用 `toast.*`，统一走 `notify`；图标按钮基本均有 `aria-label`；原生 `<button>` 均有 `type="button"`。
- `ConfirmDialog` 已覆盖主要删除 / 批量操作；Storybook 提供 common / ui 组件故事和明暗 token 故事。

---

## 关联 Issue 清单

1. [#149](https://github.com/canvay/tvbox_hub/issues/149) 表单字段与校验统一迁移到 Field 规范
2. [#150](https://github.com/canvay/tvbox_hub/issues/150) 统一状态标签：接入 StatusBadge / HealthBadge 并删除重复状态映射
3. [#151](https://github.com/canvay/tvbox_hub/issues/151) 处理闲置共享组件 FilterBar / DetailSection，明确活跃共享模式清单
4. [#152](https://github.com/canvay/tvbox_hub/issues/152) 统一加载与提交按钮状态（DataTableView、各弹窗提交、Login）
5. [#153](https://github.com/canvay/tvbox_hub/issues/153) 修复主从列表键盘可访问性，并抽取共享主从布局
6. [#154](https://github.com/canvay/tvbox_hub/issues/154) 修订 ADR-0013 与视觉规范，对齐 chats 布局 / fixed / Card / 设置与解析双栏现状
7. [#155](https://github.com/canvay/tvbox_hub/issues/155) Overview 图表颜色与尺寸 token 化（去掉 `#888888` 与魔法数）
8. [#156](https://github.com/canvay/tvbox_hub/issues/156) 清理 `space-y-*`、`md:/xl:` 断点与零散魔法数值（含 `text-[10px]`、`max-h-[...]`）
9. [#157](https://github.com/canvay/tvbox_hub/issues/157) 统一空态：DataTableView 兜底与抽屉 / 选择器手写空态
10. [#158](https://github.com/canvay/tvbox_hub/issues/158) 补齐 token 定义缺口（`--destructive-foreground`、z-index 映射、圆角）并恢复视觉回归基线
