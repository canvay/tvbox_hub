# ADR-0010：背景规范对齐 shadcn-admin

- 状态：Accepted（同日追加修订：配色方案改为照搬 shadcn-admin 精确色值，原"保留锌灰观感"条款已被取代）
- 日期：2026-12-19
- 相关：ADR-0009（视觉规范与 shadcn CLI 治理）、`docs/specs/theme-token-foundation.md`
- 取代：ADR-0009 的色值格式 / 背景令牌结构 / CLI 恢复策略；ADR-0011、ADR-0012 中「配色由锌灰极简基座决定」的表述（二者的结构与对齐决策不变）
- 参照：`D:/Dev/Projects/shadcn-admin`（satnaing/shadcn-admin v2.2.1, de00d9a）

## 背景

ADR-0009 建立了「锌灰极简」视觉体系与 token 治理，但背景相关约定仍与参照项目 shadcn-admin 存在结构性偏差：

- tvbox 有 `--surface` 与 `--card`/`--popover` 双轨，后者只是前者的别名；参照项目没有 `--surface`，`--card`/`--popover` 是真令牌。
- 深色下 tvbox 的 `card` 与 `popover` 同值（均为旧 surface），缺第三级浮层；参照项目用亮度递进 `background → card → popover`。
- tvbox 的 sidebar 令牌是两套硬编码 hex；参照项目把它们定义为基础令牌的别名，无独立色板。
- 色值格式：tvbox 用 hex，参照项目用 OKLCH。
- 页面级背景用法分散：`bg-surface` 被同时用于卡片、表格行、inline 字段、badge。

本次目标是建立可执行的背景规范并对齐参照项目的**令牌体系与用法**。初版决定保留锌灰色相、只对齐结构；同日经确认后追加修订：**配色方案也改为照搬 shadcn-admin 的精确色值**（slate 系 OKLCH），下文决策 1 以修订后为准。

## 决策

### 1. 令牌体系（`apps/admin/src/styles/theme.css`）

- 删除 `--surface` 及 `--color-surface`；`--card`/`--popover` 升为真令牌。
- **色值改为 shadcn-admin 的精确 OKLCH 值**（`:root` 与 `.dark` 共享令牌逐字取自参照项目 `theme.css`），不再保留原锌灰色值。
- 深色建立三层递进：`background` → `card` → `popover`（亮度递增 0.129 → 0.14 → 0.208；浮层靠亮度而非阴影堆叠）。
- sidebar 令牌全部改为基础令牌别名，只在 `:root` 定义，删除 `.dark` 中的硬编码 sidebar 块。
- 保留 tvbox 业务扩展 token 及其语义，但值映射进目标色板：`--subtle-foreground` → `--muted-foreground`，`--border-strong` → `--input`，`--danger` → `--destructive`，`--danger-soft`/`--ok-soft`/`--warning-soft` 用 `color-mix(in srgb, 主色 12~18%, var(--background))` 派生（不用 `in oklch`：背景令牌显式写出的 hue 为 0，与状态色按 hue 插值会把浅色底带成粉色）；`--ok`/`--warning` 目标项目无对应令牌，沿用通用绿色/琥珀色 OKLCH 值。
- 圆角保持 tvbox 的 `--radius: 0.25rem`（配色对齐不改尺寸），字体栈与 14px 正文不变。

### 2. 用法约定

- 页面根不设背景，内容区继承 body / `SidebarInset` 的 `bg-background`；内容用 `Card` 或语义令牌承载。
- 原 `bg-surface` 按语义迁移：
  - 容器类 → `bg-card`
  - 表格行 / 结果列表项 / inline 字段 → `bg-muted`（或透明）
  - 悬浮批量操作气泡 → `bg-popover`
  - `outline` badge → 透明（与参照项目一致）
- `tokens.stories.tsx` 的语义色列表改为 `background / card / popover / ...`，不再展示 `surface`。
- 拖拽浮层的内联硬编码阴影改为 `.drag-ghost`（`background: var(--popover)` + `box-shadow: var(--shadow-lg)`）。

### 3. 暗色语法主题

JSON 预览统一走 `components/common/json-view.tsx`（`JsonViewThemed`），按 `useTheme().resolvedTheme` 在 `lightTheme` / `darkTheme` 间切换，背景透明由页面容器决定；不再在每个页面固定 `lightTheme`。

### 4. 白名单例外（与参照项目一致，不算偏差）

以下写法在参照项目 shadcn-admin 中同样存在，属于既有约定而非硬编码漂移，规范中明确豁免：

- `bg-black/50` 遮罩（dialog / alert-dialog / sheet）
- `text-white` 破坏性按钮与 badge 前景
- shadcn 组件默认的 `dark:` 变体（如 `dark:bg-input/30`、`dark:bg-destructive/60`）
- 设置页等处的预览色板 `bg-white`
- 语法高亮的 `github-light` / `github-dark` 主题名

除白名单外，组件与页面不得硬编码颜色。

### 5. 治理

- `ui/badge.tsx` 的改动仅为移除 `bg-surface`，属最小背景类名改动；ADR-0009 的「`ui/` 由 CLI 独占」因此出现受控例外，后续 shadcn `add` 时须 smart-merge 保留。
- 新开本 ADR 记录转向；ADR-0009 标记为部分被取代，并同步修订其 token 表与 CLI 恢复说明；`theme-token-foundation.md` 追加背景规范章节。

### 6. 验收

- `pnpm build` 通过。
- grep 检查无硬编码颜色（白名单除外），且 `src` 下无 `surface` 残留。
- 背景 token 结构与参照项目一致：无 `--surface`、`card`/`popover` 为真令牌、sidebar 为别名、深色三层递进、全量 OKLCH。
- 不跑 E2E，不更新视觉基线截图。

## 理由

- 参照项目是同一技术栈（Tailwind v4 CSS-first + shadcn + class 暗色）的成熟实现，其背景令牌结构可直接复用，避免自造双轨。
- 最终按用户确认改为照搬参照项目配色，消除结构偏差的同时也消除色值偏差；这是同类技术栈下成本最低的对齐方式。
- OKLCH 是参照项目与 shadcn CLI 的默认格式；全量采用后，ADR-0009 中"每次 CLI 操作后把 oklch 恢复成 hex"的负担消失，只需恢复本项目色值与 `--radius`。
- 白名单以参照项目实际写法为准，避免为了形式上的"零硬编码"而偏离对齐目标、徒增对 CLI 托管组件的改写。

## 后果

- 「锌灰极简」配色被 slate 系色值取代，全站视觉语言变化较大；已确认接受。
- ADR-0009 的"配色零改动 / hex 色值"条款不再适用，以本 ADR 为准。
- 状态色（成功/警告）在目标项目无对应令牌，保留 tvbox 语义但值与目标色板不完全一致。
- `components/common/json-view.tsx` 成为 JSON 预览的唯一入口；新增预览时不得再直接引用 `lightTheme`。
- 视觉基线截图保持旧版，后续如需视觉回归须先重新采集。
