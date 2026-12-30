# 视觉规范与组件治理规格

> 状态：已实现并持续修订。**根目录 `DESIGN.md` 是本项目视觉第一准则**（视觉主题、配色角色、排版、组件与布局）；本规格仅记录视觉治理的背景与历史实现范围，不再作为视觉准则来源，与 `DESIGN.md` 冲突时以 `DESIGN.md` 为准。2026-12-21 按当前实现对齐（#154）：视觉语言以 ADR-0010 的 shadcn-admin slate 系 OKLCH 精确色值为准（不再称「锌灰极简」）；管理端为 15 个 Main 页面（见 ADR-0013 / ADR-0014）与独立登录页 `Login`；布局与活跃共享模式见下文。

## 问题描述

管理端（`apps/admin`）经过票 18 已从 Ant Design 换成手写 shadcn 风格组件（原「锌灰极简」主题，后经 ADR-0010 改为 shadcn-admin 的 slate 系 OKLCH 精确色值）。配色可以接受，但历经多次功能迭代后页面各自为政：同样的操作在不同页面用不同按钮样式与尺寸，表格、筛选栏、详情分区、状态标签、加载与空态各写各的，既不好看也难复用。仓库没有 `components.json`，`components/ui/*` 是手抄组件，无法用 shadcn CLI / skill 统一管理，本地变体与规范版正渐行渐远。我希望建立一套视觉规范：统一组件、布局与交互，提高复用，并让后续维护走 shadcn CLI + skill。

## 解决方案

配色与背景令牌以 ADR-0010 为准（照搬 shadcn-admin 的 slate 系 OKLCH 精确色值，深色按 `background → card → popover` 三层递进，圆角 `--radius: 0.25rem` 与 14px system-ui 字体栈保留），建立设计 token 体系并让所有组件只引用 token；正式接入 shadcn CLI（`components.json`），把 `ui/` 交给 CLI、`common/` 放自建跨页共享组件；抽取 `PageHeader`、`DataTableView`、`CollapsibleSection` 等共享模式，页面按 ADR-0013 / ADR-0014 的六类骨架组织（概览 / 表格管理 / 卡片网格 / 侧栏导航双栏 / 详情页 / 主从对话双栏），每批以构建、E2E 验收。主题底座另见 `docs/specs/theme-token-foundation.md`：深色由 cookie 持久化的 ThemeProvider 管理，设置页切换 UI 留后期实现。不做视觉重做、不改后端。

## 用户故事

1. 作为管理员，我希望常规页面的标题区长得一样（标题、描述、右侧操作），以便快速理解页面结构。
2. 作为管理员，我希望列表页的搜索、筛选、批量操作、刷新位置一致，以便不用重新找入口。
3. 作为管理员，我希望表格在各页的列头、行高、对齐、分页、空态一致，以便扫读效率稳定。
4. 作为管理员，我希望详情页与抽屉的查看/编辑分区在各页一致，以便内容布局可预测。
5. 作为管理员，我希望加载、空数据、错误反馈在各页表现一致，以便明确知道系统状态。
6. 作为管理员，我希望危险操作统一用确认弹窗，以便不会误删。
7. 作为管理员，我希望成功/失败反馈统一走 `sonner`，以便反馈位置与时长一致。
8. 作为维护者，我希望 `components/ui/` 由 CLI 管理、缺失组件用 `add` 补，以便升级与复用有单一来源。
9. 作为维护者，我希望 `components/common/` 放自建共享组件且不与 `ui/` 混放，以便 `shadcn add` 不覆盖业务组件。
10. 作为维护者，我希望本地自定义变体（如 `link-danger`）在对齐规范版时被保留，以便既有交互不回退。
11. 作为维护者，我希望颜色/间距只出现在 token 定义处，以便调主题只需改一处。
12. 作为维护者，我希望每批迁移可独立验收（构建 + E2E），以便问题能定位到具体批次。
13. 作为维护者，我希望文档中的页面数量、视觉语言与活跃共享模式与当前实现一致，以便后续维护者不被过时规范误导。

## 实现决策

### 视觉 token

- 沿用 `apps/admin/src/styles/theme.css` 现有 CSS 变量名；补齐 shadcn 标准别名（`--card` / `--card-foreground` / `--popover` / `--popover-foreground` / `--destructive` / `--input` / `--secondary` / `--secondary-foreground` 等）。**当前权威配色与背景令牌以 ADR-0010 为准**：色值全量 OKLCH，照搬 shadcn-admin 的 slate 系精确值；删除 `--surface`，`--card`/`--popover` 为真令牌，sidebar 令牌改为基础令牌别名；深色按 `background → card → popover` 三层亮度递进；业务状态色映射进目标色板。
- 新增 token：间距（4px 刻度，如 `--space-1`…`--space-8`）、字号/行高、圆角、阴影、层级（z-index）。具体命名在票 1 中定稿并写入 ADR-0009 的 token 表。
- 组件禁止硬编码色值与间距；语义色优先（`bg-primary`、`text-muted-foreground`、`text-destructive`），状态用 `Badge` 变体而非裸色类。白名单例外见 ADR-0010（`bg-black/50`、`text-white`、shadcn 默认 `dark:` 变体、预览色板 `bg-white`）。
- 层级 token：`--z-overlay` / `--z-popover` / `--z-toast`（50 / 50 / 100）通过 `@theme inline` 映射为 `z-overlay` / `z-popover` / `z-toast`；遮罩 / 弹窗 / 抽屉与移动面板用 `z-overlay`，浮层菜单 / tooltip / 批量操作气泡用 `z-popover`，toast 用 `z-toast`（最高）。

### shadcn CLI 治理（见 ADR-0009）

- 在 `apps/admin` 用 `pnpm dlx shadcn@latest init --base radix --preset <中性风格> --force --no-reinstall` 写配置与变量，**保留现有组件文件**。
- `components/ui/` 归 CLI；`components/common/` 归自建共享组件；现有 `src/components/*.tsx` 领域组件不迁移。
- 缺失组件用 `pnpm dlx shadcn@latest add <name>` 补齐；对齐现有组件用 CLI 的 smart-merge 流程逐个合并，保留 `link-danger` 等本地变体。
- 当前 CLI 以 `--preset`（如 `nova`、`vega`）替代旧的 `--style new-york`；实际风格在开工时按 CLI 可用列表选取并回填 ADR。

### 共享模式（`components/common/` 与 `components/data-table/`）

| 模式                                                  | 职责                                                                              | 当前使用                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| PageHeader                                            | 标题 + 描述 + 右侧操作区                                                          | 常规 Main 页面（`Profiles` / `LiveSubscriptions` 按 ADR-0014 自写 `h1`） |
| DataTableView / DataTableToolbar                      | 表格、工具栏、分页、空态、批量操作                                                | 表格管理页与详情内嵌表格                                                 |
| CollapsibleSection                                    | 可折叠分区（原文、分组、抽屉分区）                                                | 详情页、方案/订阅编辑、抽屉                                              |
| MasterDetailLayout                                    | chats 主从布局（左列表 + 右详情面板 + 移动端覆盖）                                | `Profiles` / `LiveSubscriptions`                                         |
| StateEmpty / StateLoading / StateSpinner / StateError | 统一空态、加载骨架、行内加载与错误反馈                                            | 全站                                                                     |
| ConfirmDialog                                         | 危险操作确认（`alert-dialog` 用法统一）                                           | 删除 / 批量操作                                                          |
| notify                                                | `sonner` 成功/警告/错误通知                                                       | 全站                                                                     |
| JsonViewThemed                                        | 按当前主题切换亮 / 暗语法主题的 JSON 预览                                         | 配置原文 / 方案原文                                                      |
| StatusBadge / HealthBadge 等状态标签                  | 健康、可达、连通、检测结果、服务端状态等语义标签（映射集中在 `status-badge.tsx`） | 资源站点、外部配置源、外部直播源、解析导入、概览                         |

筛选栏统一使用 `components/data-table/` 的 `DataTableToolbar`；详情分区使用 `CollapsibleSection` + `Separator`。早期规划的 `FilterBar` 与 `DetailSection` 因 0 页面引用已在 #151 删除（含对应 story 与导出）。

### 交互与样式规则（遵循 shadcn skill 的 critical rules）

- **实现 UI 时尽量复用组件并使用 shadcn UI 组件库**：先查 `components/ui/` 与 `components/common/` 有无现成组件，再用 shadcn CLI 补齐缺失项，不手写等价 markup。
- `className` 只管布局，不改颜色/字号；用 `cn()` 合并条件类；无 `space-x-*` / `space-y-*`，用 `flex gap-*`；等宽高用 `size-*`；用 `truncate`；不手写 `dark:` 覆盖；浮层层级用 `z-overlay` / `z-popover` / `z-toast`，不直接写 `z-50`（局部层叠如 sticky 表尾、头像角标可用 `z-10` / `z-20`）。
- 表单用 `FieldGroup` + `Field`；2–7 个选项用 `ToggleGroup`；输入内按钮用 `InputGroup`；校验用 `data-invalid` + `aria-invalid`（详见 `docs/specs/form-field-migration.md`）。
- `Dialog` / `Sheet` 必须有 `Title`（可 `sr-only`）；`Card` 用完整组合；按钮无 `isPending`/`isLoading`，用 `Spinner` + `disabled` 组合。
- 空态用 `Empty`（封装为 `StateEmpty`）、加载用 `Skeleton`（封装为 `StateLoading`）、提示用 `Alert`、分隔用 `Separator`、标签用 `Badge`——不手写等价 markup。
  - 页面 / 表格主区域用默认 `StateEmpty`；`DataTableView` 未传 `empty` 时兜底为 `StateEmpty`。
  - 抽屉、选择器、弹窗、折叠区与面板内小容器用 `StateEmpty compact`，不手写居中 `<p>` / `<li>` 文案。
  - 例外（轻量提示，不视作空态）：表单字段值占位或失效提示（如「未选择壁纸」「未选择解析标记」「（壁纸已失效）」）、状态徽标（如「暂无接口」Badge）、折叠区标题的 `hint` 文本，可保留普通文本。
- 页面骨架按 ADR-0013：常规页面 `PageShell(auto)` + `PageHeader` + `flex flex-col gap-4 sm:gap-6`；表格页直接用 `DataTableView` 不套 `Card`；详情页用 `CollapsibleSection` + 分隔线；`Settings` / `Parses` 为左侧 sticky 导航 + 右侧内容双栏；`Card` 仅用于概览统计/图表卡与 `Login`；`Profiles` / `LiveSubscriptions` 使用 `PageShell fixed` 的 chats 主从布局（ADR-0014）。

### 范围与分批

1. **底座**：token + `components.json`（CLI init）+ 补齐标准组件 + 共享组件骨架。
2. **列表页迁移**：各资源列表/方案/频道/外部源等页接 `PageHeader` + `DataTableView` + `DataTableToolbar` + 状态/空态。
3. **详情页与表单页迁移**：详情页接 `CollapsibleSection` + `ConfirmDialog` + Toast；表单页按 Field 规范。
4. **收口与回归**：构建 + E2E；grep 无硬编码色值/间距；`Blocked by` 前置票。

## 验收标准

- `apps/admin/components.json` 存在，`pnpm dlx shadcn@latest info --json` 能列出组件；`ui/` 内组件均由 CLI 管理。
- `components/common/` 与 `components/data-table/` 中上表活跃共享模式至少被两个以上页面实际复用；`FilterBar` / `DetailSection` 已删除（#151），状态标签统一走 `status-badge.tsx`（#150）。
- 管理端全部 15 个 Main 页面与独立 `Login` 已完成迁移（页面分类见 ADR-0013 / ADR-0014）；同类元素（按钮、表格、筛选、状态、加载、空态、反馈）跨页一致。
- `pnpm build` 通过；`pnpm test:e2e` 既有旅程按需回归。
- grep 检查：`components/` 与 `pages/` 中无硬编码色值（ADR-0010 白名单除外）、无散落间距魔数（应走 token）。
- 本地自定义变体（`button` 的 `link-danger`、`size` 等）在对齐后仍保留。

## 非目标

- 不重做视觉语言、不引入品牌色；深色按 ADR-0010 的三层亮度递进派生，不做多套配色。
- 不做设置页主题切换 UI、不做字体切换、不做布局壳迁移（见 `docs/specs/theme-token-foundation.md`）。
- 不改后端、API、数据模型与配置输出。
- 不一次性大爆炸改完全部页面，按批次可独立验收。
- 不负责其他样式体检 issue 的具体整改（状态标签统一 #150 等）。
