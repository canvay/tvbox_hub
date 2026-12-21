# ADR-0009：视觉规范与 shadcn CLI 治理

- 状态：Accepted（部分由 ADR-0010 取代：色值格式、背景令牌结构、CLI 后的恢复策略）
- 日期：2026-12-18
- 相关：票 18（UI 改版：shadcn/ui 全量替换 AntD）、`docs/agents/domain.md`

> 后续修订（2026-12-21，#150 / #151）：`FilterBar` 与 `DetailSection` 因 0 页面引用已删除（含 story 与导出）；健康 / 可达 / 连通 / 检测结果 / 服务端状态等标签已统一走 `components/common/status-badge.tsx` 的共享组件与映射（`HEALTH_STATUS_META` 为唯一健康状态映射）。当前活跃共享模式清单见 `docs/specs/visual-design-system.md` 与 ADR-0013。
>
> 后续修订（2026-12-21，#158）：删除未定义的 `--destructive-foreground` 映射与未使用的 `faded-bottom`；z-index token 通过 `@theme inline` 映射为 `z-overlay` / `z-popover` / `z-toast`，浮层组件统一使用语义工具类。

## 背景

票 18 已把 `apps/admin` 从 Ant Design 换成手写的 shadcn 风格组件，形成「锌灰极简」主题：零彩度中性灰、近黑主按钮。浅色为既有主题，深色在票 122 中以同一套灰阶反转派生新增。当前对视觉的满意度约 6/10——**配色无需改变**，问题在于 17 个页面使用的组件、内容布局与元素（按钮、表格、筛选栏、状态、加载、空态、反馈）不统一，复用率低。

> 后续修订（ADR-0010）：色相与明暗关系仍不变，但色值格式改为 OKLCH，背景令牌结构与 shadcn-admin 对齐（删除 `--surface`、`card`/`popover` 升为真令牌）。本节"配色无需改变"应理解为"不换色相/观感"，而非"色值字面不变"。

仓库没有 `components.json`，`src/components/ui/*` 是手抄进来的组件，既无法用 shadcn CLI / skill 维护，也已出现本地变体（`button` 的 `link-danger`、`size` 等）与规范版渐行渐远的风险。需要一套视觉规范 + 可持续的组件治理方式。

## 决策

1. **视觉方向不变**：保留「锌灰极简」配色（中性灰阶、近黑主色）。不引入品牌色、不做视觉重做；新增 `.dark` 时用同一套锌灰阶反转派生（见下方「主题底座」）。圆角保持 `--radius: 0.25rem`（4px），不改观感。
   - ADR-0010 取代"浅色色值零改动"：色值已全量转为 OKLCH，浅色 sidebar 与表格行底色有细微变化，见 ADR-0010。
2. **建立设计 token**：沿用 `apps/admin/src/styles/theme.css` 现有变量名（如 `--background`、`--primary`、`--muted-foreground`），补齐 shadcn 标准别名（`--card`、`--popover`、`--destructive`、`--input`、`--secondary` 等，映射到现有色值）；新增间距（4px 刻度）、字号/行高、圆角、阴影、层级 token。组件只引用 token，不硬编码颜色或间距数值。
3. **目录边界**：`apps/admin/src/components/ui/` 由 shadcn CLI 独占，不手写；跨页面的业务共享组件放 `apps/admin/src/components/common/`；现有 `src/components/*.tsx` 领域组件（如 `table-pagination`、`tag-multi-filter`）**原地保留、不迁移**，避免无谓改动。
4. **CLI 接入方式**：在 `apps/admin` 执行 `init` 写配置与 CSS 变量，**不整体覆盖**已有组件（它们带本地变体）；用 `add` 补齐缺失的标准组件；对齐现有组件时逐个 smart-merge，保留本地改动。
   - 命令使用项目包管理器：`pnpm dlx shadcn@latest ...`（本仓库 `packageManager=pnpm@12.18.0`）。
   - 当前 CLI 已无 `--style new-york` 参数，改用 `--base radix` + `--preset <中性风格>`。实际选用 **`--preset nova`**（紧凑几何，与当前 32px 控件高度、4px 圆角最接近），`components.json` 中 `style=radix-nova`、`baseColor=neutral`。
   - 实际命令：`pnpm dlx shadcn@latest init --base radix --preset nova --template vite --no-monorepo --force --no-reinstall -y`，随后 `pnpm dlx shadcn@latest info --json` 列出组件，再用 `add` 补齐缺失项。
   - **重要**：CLI 的 init/preset 会重写 `src/styles/theme.css` 的 `:root`/`.dark` 色值为 oklch、`--radius` 改为 `0.625rem`，并覆盖 `button.tsx` / `utils.ts`（即便 `--no-reinstall` 也覆盖这三个基础文件）。每次 CLI 主题操作后必须：把 `theme.css` 的色值恢复为「锌灰极简」**本项目的 OKLCH 值**（见下方 Token 表与 `theme.css`）与 `--radius: 0.25rem`，并从 git 恢复本地自定义变体（`button.tsx` 的 `link-danger` / `size` 等、`utils.ts` 的自建 `cn`）。`--no-reinstall` 只保证不重装组件，不保证不动这三个基础文件。ADR-0010 后色值已是 OKLCH，不再需要"把 oklch 恢复成 hex"。
5. **统一跨页模式**（抽取到 `components/common/`）：PageHeader（标题+描述+右侧操作）、FilterBar/Toolbar（搜索+筛选+批量操作+刷新）、DataTable 封装（列/排序/空态/分页，接现有 `table-pagination`）、详情页查看/编辑分区布局、StatusBadge、Empty/Loading/Error 状态、ConfirmDialog、toast 规范（`sonner`）。
6. **实施与验收**：底座先行（token + `components.json` + 共享组件），再按优先级逐页迁移，每批独立验收。每批跑 `pnpm build` + E2E，关键页用 Playwright 截图基线；grep 检查无硬编码颜色/间距。
7. **主题底座（票 120–122）**：样式拆为 `src/styles/theme.css`（token）与 `src/styles/index.css`（`@layer base`、`@utility`、折叠动画）；主题由 `src/context/theme-provider.tsx` 管理 light/dark/system，cookie `vite-ui-theme` 持久化，在 `<html>` 上挂 `light`/`dark` class；`sonner` 的主题来源改用该 Provider，不再依赖 `next-themes`。设置页切换 UI 与多套配色不在本次范围，但架构已预留：多套配色只需用 `[data-theme='xxx']` 覆盖同名变量，组件无需改动。

## Token 表（票 1 定稿，票 122 补深色）

全部定义在 `apps/admin/src/styles/theme.css`，组件与页面只引用工具类名，不硬编码数值。下表为 ADR-0009 定稿时的 hex 值；ADR-0010 后色值已全量转为 OKLCH、删除 `--surface`，背景层级改为 `background → card → popover`，sidebar 令牌改为别名。当前权威定义以 `theme.css` 与 ADR-0010 为准，下表仅保留作历史对照。深色沿用同一套灰阶反转（如 `--background: oklch(0.210 0.006 285.9)`、`--card: oklch(0.274 0.005 286.0)`、`--popover: oklch(0.370 0.012 285.8)`），不引入新色相。

| 类别        | Token                                                    | 值 / 工具                                                              | 说明                                                                                                                 |
| ----------- | -------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 基础色      | `--background` / `--card` / `--foreground`               | `#fafafa` / `#ffffff` / `#18181b`                                      | 页面底 / 卡片底 / 主文字（`--surface` 已由 ADR-0010 删除）                                                           |
| 基础色      | `--muted` / `--muted-foreground` / `--subtle-foreground` | `#f4f4f5` / `#71717a` / `#a1a1aa`                                      | 次级底 / 次级文字 / 弱提示                                                                                           |
| 基础色      | `--border` / `--border-strong`                           | `#e4e4e7` / `#d4d4d8`                                                  | 常规边框 / 强调边框（输入框）                                                                                        |
| 基础色      | `--primary` / `--primary-foreground`                     | `#18181b` / `#fafafa`                                                  | 主按钮                                                                                                               |
| 基础色      | `--accent` / `--accent-foreground`                       | `#f0f0f2` / `#18181b`                                                  | hover / 次级操作                                                                                                     |
| 状态色      | `--ok` / `--ok-soft`                                     | `#15803d` / `#e7f6ec`                                                  | 成功                                                                                                                 |
| 状态色      | `--danger` / `--danger-soft`                             | `#b91c1c` / `#fdecec`                                                  | 危险 / 失败                                                                                                          |
| 状态色      | `--warning` / `--warning-soft`                           | `#92700c` / `#fdf3e0`                                                  | 警告                                                                                                                 |
| 焦点        | `--ring`                                                 | `#a1a1aa`                                                              | `focus-visible:outline-ring`                                                                                         |
| shadcn 别名 | `--card` / `--card-foreground`                           | `var(--surface)` / `var(--foreground)`                                 | 卡片；ADR-0010 后为真令牌 `oklch(1 0 0)`                                                                             |
| shadcn 别名 | `--popover` / `--popover-foreground`                     | `var(--surface)` / `var(--foreground)`                                 | 浮层；ADR-0010 后为真令牌，深色比 card 更亮                                                                          |
| shadcn 别名 | `--destructive`                                          | 破坏性红色（shadcn v4 无 `--destructive-foreground`）                  | 破坏性操作；按钮前景沿用白名单 `text-white`                                                                          |
| shadcn 别名 | `--input`                                                | `var(--border-strong)`                                                 | 输入框边框                                                                                                           |
| shadcn 别名 | `--secondary` / `--secondary-foreground`                 | `var(--accent)` / `var(--accent-foreground)`                           | 次级表面                                                                                                             |
| 排版        | `--font-sans`                                            | `system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`  | 字体栈，body 与 `font-sans` 共用                                                                                     |
| 排版        | 字号                                                     | `text-xs` 12px / `text-sm` 14px / `text-base` 16px                     | body 基准 14px；行高 `leading-snug` / `leading-relaxed`                                                              |
| 间距        | `--spacing`                                              | `0.25rem`（4px）                                                       | `p-1` / `gap-2` / `h-8` = 1/2/8 × 基准                                                                               |
| 圆角        | `--radius` → `rounded-base`                              | `0.25rem`（4px）                                                       | `rounded-sm` 4px、`rounded-md` 6px、`rounded-lg` 8px、`rounded-xl` 12px、`rounded-full` 胶囊；派生命名保持改造前观感 |
| 阴影        | `shadow-sm` / `shadow-md` / `shadow-lg`                  | Tailwind 语义层级                                                      | 卡片 / 浮层 / 弹窗，不自定义色值                                                                                     |
| 层级        | `--z-overlay` / `--z-popover` / `--z-toast`              | 映射为 `z-overlay` / `z-popover` / `z-toast`（值 `50` / `50` / `100`） | 遮罩 / 弹窗 / 抽屉与移动面板用 `z-overlay`，浮层菜单 / tooltip / 批量操作气泡用 `z-popover`，toast 最高              |

## 落地结果（票 1–6）

- `components.json`：`style=radix-nova`、`baseColor=neutral`、`iconLibrary=lucide`；CLI `info --json` 可列出组件。
- 补齐标准组件：`empty`、`skeleton`、`separator`、`field`/`field-group`、`toggle`/`toggle-group`、`dropdown-menu`、`tooltip`、`tabs`、`sonner`。
- 共享层 `components/common/`：`PageHeader`、`FilterBar`、`DataTable`、`DetailSection`、`StatusBadge`/`HealthBadge`、`StateEmpty`/`StateLoading`/`StateSpinner`/`StateError`、`ConfirmDialog`、`notify`。
- 全站统一：`toast.*` → `notify.*`；空态 → `StateEmpty`；表格加载 → `StateLoading`；确认弹窗 → `ConfirmDialog`；健康状态 → `HealthBadge`。
- 视觉基线：`apps/e2e/tests/visual-baseline.spec.ts`（关键页浅 / 深色截图基线与统一结构断言，方案与更新流程见 ADR-0015）。
- 已知 CLI 副作用：init 覆盖了 `button.tsx`、`utils.ts`、`label.tsx` 且重写主题色；已恢复本地变体（button 的 `link-danger`/`size`、自建 `cn`）与主题，并写入本节「重要」条目。

## 理由

- 配色满意度已够用，推倒重来成本高、风险大且无收益；真正的痛点是**不统一**与**不可维护**，而非视觉语言本身。
- token 化让「换主题/调间距」集中到一处，是 shadcn CLI/skill 可维护的前提；沿用现有变量名可避免全站改写。
- `ui/` 归 CLI、`common/` 归自建，物理隔离才能让 `shadcn add` 永不覆盖业务组件。
- 不整体覆盖组件可保住票 18 以来积累的本地变体；逐个 smart-merge 是收益/风险最优解。

## 后果

- 需要一次性补齐 `Empty`、`Skeleton`、`Separator`、`Field`/`FieldGroup`、`ToggleGroup`、`DropdownMenu`、`Tooltip`、`Tabs` 等标准组件（以 CLI `info` 与实际缺失为准）。
- 页面迁移涉及全部 17 个管理端页面，必须分批；E2E 以既有旅程为主，新增少量截图基线，避免一次性重写测试。
- 现有 `src/components/*.tsx` 领域组件保持原位，仅在新抽取的跨页共享组件上建立 `common/` 约定；两套目录短期并存是有意为之。
- 深色模式以 `.dark` token 块提供，所有颜色仍必须走语义 token；禁止散落的 `dark:` 手写覆盖，深浅差异集中定义在 `theme.css`。例外（见 ADR-0010）：shadcn 组件自带的 `dark:` 变体、`bg-black/50` 遮罩、`text-white` 破坏性前景、预览色板 `bg-white`。
