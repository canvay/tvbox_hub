# 规格：布局壳迁移到 shadcn-admin 视觉

## 问题陈述

管理端（`apps/admin`）已完成视觉规范与主题底座（ADR-0009、票 120–122），组件与 token 已统一，但布局壳仍是自研形态：固定 `w-52` 侧栏、全局页头（面包屑 + 标题）、hash 路由，侧栏不能折叠、没有全局搜索、响应式缺失。参照物 `D:\Dev\Projects\shadcn-admin`（satnaing/shadcn-admin）的壳是 shadcn `Sidebar` 体系 + 顶栏 + `Cmd+K` 全局搜索 + 响应式，视觉与交互都更完整。此前规格把「布局壳迁移」明确列为范围外，现在补上这块：只换壳，不动既有组件与业务内容，配色保持「锌灰极简」不变。

## 解决方案

以本地仓库 `D:\Dev\Projects\shadcn-admin` 为蓝本迁移布局壳：引入 shadcn `Sidebar` 原语与 `command`/`collapsible`/`avatar`/`scroll-area`/`sheet` 等壳依赖组件，搭 `components/layout/` 组合层（AppTitle / NavGroup / NavUser / AppSidebar / Header / Main / PageShell / CommandMenu / Search / ThemeSwitch），用我们的 15 个导航项与 2 个分组填充侧栏，保留 hash 路由；顶栏去掉面包屑与标题，仅留 SidebarTrigger + 搜索 + 主题切换；17 个页面改为逐页 `PageShell` 包装；新原语走 shadcn CLI 并恢复主题色值与本地变体；E2E 连带调整。

## 用户故事

1. 作为管理员，我希望侧栏可折叠到图标模式，以便内容区更宽。
2. 作为管理员，我希望侧栏展开态被记住，以便刷新后保持习惯的形态。
3. 作为管理员，我希望窄屏下侧栏变为抽屉，以便移动端也能操作。
4. 作为管理员，我希望按 `Cmd+K` 打开全局搜索，以便快速跳到任意页面。
5. 作为管理员，我希望搜索里能直接切换明暗主题，以便不用去设置页。
6. 作为管理员，我希望顶栏有主题切换按钮，以便随时切换明暗。
7. 作为管理员，我希望侧栏底部仍是设置/退出登录，以便账号入口位置不变。
8. 作为管理员，我希望顶栏不再显示面包屑与页面标题，以便页面标题由页面自身统一控制。
9. 作为开发者，我希望新壳组件与业务组件物理隔离，以便 CLI 升级不覆盖业务代码。
10. 作为开发者，我希望导航数据集中定义，以便增删页面只改一处。
11. 作为开发者，我希望导航高亮兼容 hash 路由，以便详情页与子页也能正确激活。
12. 作为维护者，我希望新原语由 CLI 管理，以便与 ADR-0009 的治理约定一致。
13. 作为维护者，我希望配色与 token 一个都不改，以便本次迁移零视觉回退。
14. 作为维护者，我希望 `account-menu-trigger` 测试 ID 保留，以便既有 6 个 E2E 旅程不回归。
15. 作为维护者，希望面包屑 E2E 删除、视觉基线更新，以便测试与实现一致。
16. 作为维护者，希望 Storybook 覆盖新壳组件，以便明暗两套下可回归。
17. 作为维护者，希望每批可独立构建与验收，以便问题能定位到具体批次。

## 实现决策

1. **参照物**：以本地 `D:\Dev\Projects\shadcn-admin` 为唯一蓝本（satnaing/shadcn-admin，Vite + TanStack Router + shadcn/ui）。它的布局组合可借鉴，但其 `components.json` 是 new-york/slate，与我们的 radix-nova/neutral 不符，不整文件拷 `ui/`。
2. **范围**：只换布局壳，**不动现有 `ui/`、`common/` 组件，不动 17 页业务内容、数据、API**；壳依赖的新组件作为新文件引入。
3. **配色/token**：保留「锌灰极简」现有 token 与色值，浅色零改动、深色同色阶反转；新壳只引用现有语义 token，不硬编码色值。圆角 `--radius: 0.25rem` 不变。
4. **新原语来源**：用 `pnpm --filter @tvbox-hub/admin exec shadcn add sidebar command collapsible avatar scroll-area sheet -y -o` 走 CLI（CLI v4.24.1）；按 ADR-0009 约定，CLI 后恢复 `theme.css` 色值、`button.tsx` 本地变体与自建 `cn`。`sheet` 复用现有 `@radix-ui/react-dialog`，不需要 vaul；collapsible/avatar/scroll-area 由已装的统一 `radix-ui` 包提供，实际只新增 `cmdk` 依赖。CLI 同时生成 `use-mobile` hook（768px 断点）与 `input-group` 原语。为兼容新原语，本地 `button.tsx` 增加 `icon-sm` 尺寸与 `outline` 变体，`dialog.tsx` 增加 `showCloseButton` 开关（默认 true，既有行为不变）。**CLI 生成的 `CommandDialog` 缺少 `<Command>` 根包裹**，打开时会抛 `cmdk` 的 `Cannot read properties of undefined (reading 'subscribe')`；已按参照物补回 `<Command>` 包裹，并由 `search-journey` E2E 覆盖。
5. **组合层落位**：标准 shadcn 原语进 `components/ui/`（CLI 独占）；壳组合（AppTitle / NavGroup / NavUser / AppSidebar / Header / Main / PageShell / CommandMenu / Search / ThemeSwitch）进新 `components/layout/`；导航数据集中定义在 `components/layout/data/sidebar-data.ts`。
6. **壳结构**：`SidebarProvider` → `AppSidebar` + `SidebarInset`；`SidebarHeader` 用 `AppTitle`（TVBox Hub 品牌，去掉假团队切换与赞助链接）；`SidebarContent` 用 `NavGroup` 渲染导航；`SidebarFooter` 用 `NavUser` 放账号菜单（设置 / 退出登录），保留 `data-testid="account-menu-trigger"`；保留 `SidebarRail`。
7. **导航映射**：概览为顶层项；资源管理、配置管理为两个可折叠组；设置与接口文档放入「其他」组（接口文档为 `target="_blank"` 外链，需特殊处理）。`checkIsActive` 按 `#/page` 改写，详情页与 `#/parse` 子页正确激活。
8. **布局默认值**：`LayoutProvider` 带 cookie 持久化，但固定默认 `variant=inset`、`collapsible=icon`；**不做 ConfigDrawer 切换 UI**。侧栏展开态沿用 shadcn `Sidebar` 自带 cookie（`sidebar_state`）。
9. **顶栏**：`Header` 只留 SidebarTrigger + 搜索入口 + 主题切换；**不要面包屑、不要页面标题、不要 TopNav、不要 ProfileDropdown**（与侧栏底部账号菜单重复）。由 `PageShell` 统一渲染，17 页只包一层。
10. **逐页套壳**：采用 expand–contract——先建 `PageShell`（新壳就绪但旧壳仍在，构建保持绿），再一次性把 17 页包进 `PageShell` 并从 `App.tsx` 移除旧侧栏/页头/`buildCrumbs`/`detailLabel`，最后删除旧壳残留。
11. **命令面板**：`CommandMenu` 只搜导航项（含子项）+ 主题命令（light/dark/system），不接业务数据搜索（需 API，超出范围）。`SearchProvider` 处理 `Cmd/Ctrl+K`，并渲染 `CommandMenu`。
12. **响应式**：`Sidebar` 自带 mobile 分支（Sheet 抽屉），`useIsMobile` 提供断点；窄屏下侧栏变为抽屉。
13. **E2E 调整**：删除 `breadcrumb-journey.spec.ts`（去面包屑后整篇失效）；`visual-baseline.spec.ts` 去掉 `header h1` 断言、保留截图并更新基线；`account-menu-trigger` 测试 ID 保留，其余旅程零改动。

## 测试决策

- 好测试的标准：只验证外部可观察行为——构建是否通过、导航是否可点且高亮正确、命令面板是否可打开并跳转/切主题、侧栏是否可折叠且状态持久化、E2E 既有旅程是否全绿；不验证实现细节或类名拼接。
- 主 seam（沿用既有）：`apps/e2e` 的 Playwright 旅程 + `apps/admin` 的 Storybook。不新增测试框架。
- 静态门禁：`pnpm --filter @tvbox-hub/admin build`、`build-storybook`；grep 检查新壳与页面无硬编码色值。`ui/` 的本地变体只允许 ADR-0011 已记录的两处（button 的 `icon-sm`/`outline`、dialog 的 `showCloseButton`），其余改动须回退。
- 回归门禁：既有 E2E 全绿（除删除的面包屑旅程）；`visual-baseline` 更新后作为新壳视觉基线。
- 视觉基线：新壳组件在 Storybook 明暗两套各渲染一遍；设置页截图基线更新。

## 范围外

- 现有 `ui/`、`common/` 组件与 17 页业务内容、数据、API 的改动。
- 配色/token 变更、字体切换、圆角调整。
- hash 路由改为 TanStack Router。
- 数据表迁移到 TanStack Table 模式。
- 布局壳的 variant/collapsible 切换 UI（ConfigDrawer）。
- 命令面板接入业务数据搜索。
- 后端、API、数据模型与配置输出变更。
- CI / 部署接入。

## 进一步说明

- 四批子票为线性链：底座 → 壳组合 → 切换 → 收口；前一批不绿，后一批不开工。
- 本地参照物只作蓝本，不拷其 `ui/` 文件；CLI 副作用恢复沿用 ADR-0009 既有约定。
- 规格确认后出子票；收到明确的「开工」指令才开始实现。
