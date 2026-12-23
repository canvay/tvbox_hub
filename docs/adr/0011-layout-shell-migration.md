# ADR-0011：布局壳迁移到 shadcn-admin 结构

- 状态：Accepted
- 日期：2026-12-18
- 相关：`docs/specs/layout-shell-migration.md`、ADR-0009、ADR-0010、ADR-0013、ADR-0014
- 后续修订（ADR-0010）：下文「保留『锌灰极简』token」的表述已被取代——配色与背景令牌后由 ADR-0010 改为对齐 shadcn-admin 的 slate 系 OKLCH 色值；本决策的结构与导航约定不受影响。

管理端布局壳从自研固定侧栏 + 全局页头迁移为 `D:\Dev\Projects\shadcn-admin`（satnaing/shadcn-admin）的 shadcn `Sidebar` + 顶栏 + `Cmd+K` 命令面板结构，但**保留「锌灰极简」token、hash 路由与现有组件/业务内容**：新壳是结构升级而非视觉重做。顶栏去掉面包屑与页面标题（由页面自身的 PageHeader 承担），17 页改用逐页 `PageShell` 包装（expand–contract，每批保持构建绿）。

## Considered Options

- **全局 Header vs 逐页 Header**：参照物是每页各自渲染 `<Header>`；改为壳里放一个全局 Header 可少改 17 页，但会与页面自身的 PageHeader 标题重复，且偏离参照物结构。选逐页 `PageShell`，用一层包装避免 toolbar 重复 17 遍。
- **CLI add vs 直接拷参照物 `ui/`**：参照物的 `components.json` 是 new-york/slate，与我们的 radix-nova/neutral 不符，且整文件拷会脱离 CLI 治理；选 CLI `add` 并恢复主题色值与本地变体（ADR-0009 既有约定）。
- **保留面包屑 vs 去掉**：保留可少改 E2E，但参照物顶栏没有面包屑，且我们页面自身已有 PageHeader 标题，保留会重复；选去掉，并删除对应的面包屑 E2E 旅程。
- **带 ConfigDrawer 布局切换 UI vs 固定默认值**：参照物提供 variant/collapsible 切换，但家庭自用后台无需布局自定义，且会增加壳的复杂度；选固定 `variant=inset`、`collapsible=icon`，保留 cookie 持久化。

## Consequences

- 实际只新增 `cmdk` 依赖（collapsible/avatar/scroll-area 由已装的统一 `radix-ui` 包提供）；CLI 生成 `use-mobile` hook 与 `input-group` 原语，`sidebar` 原语纳入 CLI 治理。为兼容新原语，本地 `button.tsx` 增加 `icon-sm`/`outline`，`dialog.tsx` 增加 `showCloseButton`（默认 true，行为不变）。CLI 生成的 `CommandDialog` 缺 `<Command>` 根包裹，已补回——否则点击搜索会触发 `cmdk` context 缺失错误。
- 17 个页面需套 `PageShell`，并与 `App.tsx` 旧壳切换同批完成，避免双壳并存。
- `breadcrumb-journey.spec.ts` 删除；`visual-baseline` 的 h1 断言移除并更新截图基线；新 `NavUser` 必须保留 `account-menu-trigger` 测试 ID（6 个 E2E 旅程依赖）。
- 导航高亮需按 hash 路由改写 `checkIsActive`；接口文档为外链需特殊处理。
- 本决策与 ADR-0009「不做布局壳迁移」的范围边界不同：那是当时的范围外，本 ADR 是后续独立批次，配色与组件治理约定继续沿用。
