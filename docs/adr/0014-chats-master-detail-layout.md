# ADR-0014：方案与直播方案页采用 chats 式主从布局与 PageShell fixed

- 状态：Accepted
- 日期：2026-12-19（实现于提交 e64fb4b；2026-12-21 补记 ADR）
- 相关：ADR-0011（布局壳）、ADR-0013（Main 内容区布局分类）、`docs/specs/main-content-layout-normalization.md`

## 背景

`Profiles`（接口方案）与 `LiveSubscriptions`（直播方案）都是「左侧列表 + 右侧详情/编辑」的主从页面：选中一个方案或订阅后在右侧查看或编辑成员、排序、保存。布局规范化初版把它们当作普通双栏页（`PageHeader` + `1fr:4fr` 网格 + 整页 `auto` 滚动），但列表与右侧编辑区高度差异大，右侧操作按钮需要常驻，长内容下整页滚动会带走操作栏；移动端也无法从列表进入详情再返回。

参照物 shadcn-admin 的 chats 页面提供了更适合这种场景的骨架：左列标题 + 可滚动列表，右侧详情面板带常驻操作栏，移动端选中后覆盖全屏、可返回。实现时两页改为该骨架并使用 `<PageShell fixed>`（提交 e64fb4b），后续未同步文档；本 ADR 补记该决策及其边界。

## 决策

1. **适用范围**：仅 `Profiles` 与 `LiveSubscriptions` 使用 chats 主从布局与 `<PageShell fixed>`。其余页面保持 `<PageShell>` 默认（`auto`）整页滚动。
2. **`PageShell fixed` 契约**：
   - `Main` 在 `fixed` 时附加 `overflow-hidden`，页面根容器用 `flex min-h-0 flex-1 flex-col` 撑满可用高度；滚动职责交给页面内部。
   - **左列**：`flex w-full flex-col gap-2 sm:w-56 lg:w-72`；顶部为页面主标题（自写 `<h1 class="text-2xl font-bold">`）+ 图标 + 主操作图标按钮；下方 `ScrollArea` 渲染列表，空态用 `StateEmpty`。列表行使用可键盘聚焦的 `button`，操作区在 `group-hover` / `group-focus-within` 与 `pointer-coarse` 下可见。
   - **右面板**：`flex-1 flex-col border bg-background shadow-xs sm:rounded-md`；顶栏 `flex flex-none items-center justify-between gap-2 bg-card p-4 shadow-sm` 常驻显示当前项名称与操作按钮（查看/编辑/保存/取消）；内容区 `min-h-0 flex-1 overflow-y-auto p-4` 独立滚动。
   - **移动端**：右面板默认 `absolute inset-0 start-full z-overlay hidden w-full ... sm:static sm:z-auto sm:flex`；点击左列列表项后通过页面状态追加 `inset-s-0 flex` 覆盖全屏，顶栏提供 `sm:hidden` 返回按钮收起面板。
   - **未选中任何项**：右侧显示居中图标占位（`h2 text-xl font-semibold` + 说明文字）。
3. **标题与 `PageHeader`**：两页不使用 `PageHeader`。左列自写 `h1` 作为页面主标题；右面板顶栏标题为 `text-base font-semibold` 的文本（非标题元素）。`PageHeader` 的 `h2` 约定仍适用于其余 Main 页面（见 ADR-0013）。
4. **容器与 Card**：不使用 `Card` 作为外框；右面板使用 `border + bg-background`，顶栏使用 `bg-card` 区分层级。
5. **边界**：`fixed` 与 chats 布局是两页专属例外，不是通用页面模板。表格管理页、卡片网格页、详情页、侧栏导航双栏与设置/解析页仍走 `auto`；新增类似主从编辑页若需要 `fixed`，须先新增或修订 ADR。

## Considered Options

- **保留 `auto` + `PageHeader` + `1fr:4fr` 双栏**：列表与详情共用整页滚动，右侧操作栏无法在长内容中常驻，移动端需要额外详情路由或滚动定位。放弃。
- **应用级全局左右分栏**：只有两页需要，引入全局布局状态与路由耦合，收益低。放弃。
- **用 `Card` 包右面板**：与 chats 参照物的面板样式不一致，且出现双层边框。放弃。
- **采用 chats 布局 + `fixed`（采纳）**：与参照物一致，左列表与右面板各自滚动，移动端有明确的覆盖/返回交互。

## Consequences

- `Main` 的 `fixed` 模式从「保留但不使用」变为实际使用；修改 `Main` / `PageShell` 时需保持 `fixed` 下的 `overflow-hidden` 与内部滚动语义。
- 两页标题层级为 `h1`，与其余页面 `PageHeader`（`h2`）不同；新页面按 ADR-0013 默认使用 `PageHeader`，只有 chats 类页面照本 ADR 实现。
- 移动端覆盖式详情依赖页面内 `mobilePaneOpen` 状态与 `sm` 断点；相关 E2E 主要在桌面宽度运行，若调整断点需回归移动端交互。
- 主从骨架由 `components/common/master-detail-layout.tsx`（`MasterDetailLayout`）统一实现，`Profiles` 与 `LiveSubscriptions` 只提供数据、详情内容与操作按钮；布局断点统一为 `sm` / `lg`，不再使用 `2xl` 宽度变体。
- 列表区域使用 `ScrollArea` 与 `sm:w-56 lg:w-72` 宽度；内容区独立滚动，页面不再承担整页滚动。
