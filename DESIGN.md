# TVBox Hub 视觉规范

本文件是给 AI 编码 agent 使用的视觉规范，也是 `apps/admin` 界面实现、修改与评审的第一准则：必须遵守这里的视觉基调、token、组件、布局与交付检查项。

- 本文件独立生效，不依赖其他文档；其他文档或历史约定与本文件冲突时，以本文件为准，并同步修正冲突方。
- `apps/admin/src/styles/theme.css` 是本文件 token 的实现落点；实现与本文件不一致时应修正实现（确需调整规范时再同时修改本文件与 token）。
- 不涉及界面的改动无需遵循此文件，但也不要破坏既有视觉约定。

## 1. 使用方式与硬约束

实现新页面或组件前按顺序决策：

1. 判断页面属于哪类骨架（见「页面布局」），优先复用 `PageShell` / `PageHeader` / `Main` / `DataTableView` / `MasterDetailLayout`。
2. 从 `components/ui/`、`components/common/`、`components/data-table/` 选用现成组件；缺 shadcn 组件时用 `pnpm dlx shadcn@latest add <name>`，不手写等价 markup。
3. 只用语义 token 与既定间距/字号刻度，不引入裸色值、网络字体或新视觉风格。
4. 补齐空态、加载态、错误态、校验态与响应式，再按「交付前检查清单」自查。

硬约束（任何页面都不得违反）：

- 视觉基调：冷静、克制、信息密度高的运维工作台；工具感而非营销感。
- 中性 slate 灰阶 + 语义状态色（绿成功、红危险、琥珀警告、蓝青图表），无品牌彩度色。
- 控件与卡片默认圆角 **6px**（`rounded-md`），面板/代码块等常用 **4px**（`rounded-base`）；控件高度 **32px**，正文 **14px**，最大标题 **24px**。
- 深度主要来自 1px 描边与底色层次，不用重阴影、渐变、玻璃拟态、装饰性插画。
- 颜色、圆角、字号差异全部走 token；禁止在组件里写裸色值和 `dark:` 覆盖（白名单例外：`bg-black/50` 遮罩、`text-white` 破坏性前景、shadcn 组件自带的 `dark:` 变体等）。
- 状态色只表达语义，不用于装饰；图表只用 `chart-1..5`。
- 空态/加载/错误/确认/通知必须复用统一模式。

## 2. 视觉基调

- 浅色模式：页面与卡片同为纯白，容器靠 1px 冷灰描边和 6px 圆角区分。
- 深色模式：`background → card → popover` 三级亮度递进（`#020618` → `#020919` → `#0f172b`），浮层刻意比卡片亮一档，不靠厚阴影分层。
- 字体：统一系统字体栈 `system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`，不加载网络字体；正文 14px，数字列启用 `tabular-nums`，标识/配置原文用 `font-mono`。
- 密度：主内容区 `px-4 py-6`，区块间距 16px（移动）→ 24px（`sm:` 以上）；表格表头 40px、单行行高约 36px（双行名称约 52px），一屏可并置大量配置项。
- 阴影：卡片 `shadow-sm`，弹窗 `shadow-lg`，顶栏滚动后轻阴影；其余用描边与底色差表达层次。

## 3. 颜色 token

源码以 OKLCH 定义，下表 hex 为近似参考值。**实现只使用 token 名**，不要直接抄 hex。

| Token                            | 浅色                                              | 深色                                              | 用途                                                             |
| -------------------------------- | ------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------- |
| `background`                     | `#ffffff`                                         | `#020618`                                         | 页面画布                                                         |
| `card`                           | `#ffffff`                                         | `#020919`                                         | 卡片容器                                                         |
| `popover`                        | `#ffffff`                                         | `#0f172b`                                         | 浮层：菜单、弹层、抽屉、Tooltip                                  |
| `foreground`                     | `#020618`                                         | `#f8fafc`                                         | 主文字、标题、表头、正文                                         |
| `muted-foreground`               | `#62748e`                                         | `#90a1b9`                                         | 次要文字、描述、标签、占位符、坐标轴                             |
| `subtle-foreground`              | `#62748e`                                         | `#90a1b9`                                         | 最弱一级提示：副标题、hint、锁定图标                             |
| `primary` / `primary-foreground` | `#0f172b` / `#f8fafc`                             | `#e2e8f0` / `#0f172b`                             | 主按钮、选中态、强调操作                                         |
| `secondary` / `muted` / `accent` | `#f1f5f9`                                         | `#1d293d`                                         | 次级面：表头/行悬停、选中行、骨架屏、徽标默认底、按钮/菜单 hover |
| `border` / `input`               | `#e2e8f0`                                         | 白色 10%–15%                                      | 卡片、表格、输入框、分隔线统一描边                               |
| `ring`                           | `#90a1b9`                                         | `#6a7282`                                         | `focus-visible` 焦点环                                           |
| `destructive` / `danger`         | `#e7000b`                                         | `#ff6467`                                         | 危险操作、错误、失效状态                                         |
| `danger-soft`                    | 红 12% 混底                                       | 红 18% 混底                                       | 危险软底徽标/提示                                                |
| `ok` / `ok-soft`                 | `#15803d` / 12% 软底                              | `#4ade80` / 18% 软底                              | 成功、连通、上架                                                 |
| `warning` / `warning-soft`       | `#92700c` / 12% 软底                              | `#fbbf25` / 18% 软底                              | 警告状态                                                         |
| `chart-1..5`                     | `#009689` `#1447e6` `#104e64` `#09b2c7` `#0f74c5` | `#00b0eb` `#43c3c5` `#009689` `#2a8eff` `#69cee6` | 概览图表专用                                                     |

规则：

- 禁止硬编码颜色（`#xxx`、`rgb()`、Tailwind 调色板类如 `bg-slate-100`）；只使用语义 token 对应的工具类（如 `bg-background`、`text-muted-foreground`、`border-border`、`bg-accent`）；前述白名单例外除外。
- 深浅模式差异只由 token 承担，不在业务组件里写 `dark:` 样式；shadcn 组件自带 `dark:` 变体属白名单例外。
- 状态标签统一走 `StatusBadge`（tone 取 `default` / `outline` / `ok` / `warning` / `danger` / `primary`），不在页面自定义状态色；非状态的分类/计数徽标可直接用 `Badge` 变体。
- 分层浮层用 `z-overlay` / `z-popover` / `z-toast`，不手写 `z-50` 等魔法数值；局部层叠（sticky 表列/表尾、侧栏、头像角标等）可用 `z-10` / `z-20`。
- 需要新颜色时新增语义 token 并同步浅/深两套值，同时更新本文件与 `theme.css`。

## 4. 排版、间距与圆角

### 排版层级

| 场景            | 规范                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------- |
| 页面标题        | 24px / 700（`PageHeader` 的 `h2` 带 `tracking-tight`；主从布局 `h1` 为 `text-2xl font-bold`） |
| 概览统计数字    | 24px / 700 / `tabular-nums`                                                                   |
| 登录品牌字      | 20px / 700 / `tracking-tight`                                                                 |
| 弹窗标题        | 18px / 600（`DialogTitle`）                                                                   |
| 双栏分区标题    | 18px / 500（设置/解析页 `h3`）                                                                |
| 卡片标题        | 16px / 600 / `leading-none`（`CardTitle`）；统计卡可用 14px / 500                             |
| 正文与输入框    | 14px / 400；移动端（<768px）输入控件强制 16px 防 iOS 缩放                                     |
| 标签与按钮      | 14px / 500（`text-sm font-medium`）                                                           |
| 描述文案        | 14px / 400 / `text-muted-foreground`                                                          |
| 徽标与辅助信息  | 12px / 500（`text-xs`）；弱提示用 `text-subtle`                                               |
| 等宽副标题/标识 | 12px `font-mono`                                                                              |

- 页面级层次以 24px 页面标题、18px 分区/弹窗标题、16px 卡片标题、14px 正文为主；不新增展示字号。
- 页面标题用 `tracking-tight`（`PageHeader` 的 `h2`），正文不加字距；正文行高约 `leading-5`，描述可 `leading-relaxed`。

### 间距与尺寸

- 基准 4px（`--spacing: 0.25rem`），常用刻度：4 / 8 / 12 / 16 / 24 / 32px。
- 页面内边距水平 16px、垂直 24px；区块间距 16px（移动）→ 24px（`sm:` 以上）；卡片内边距 16–20px；表单项之间 20px（`FieldGroup` 默认 `gap-5`）。
- 常用组合：标题与描述 `gap-0.5`，图标与文字 `gap-1.5`–`gap-2`，区块之间 `gap-4` / `gap-6`。
- 控件高度：按钮、输入、下拉、切换默认 32px（`h-8`），`sm` 28px（`h-7`）；按钮 `lg` 40px（`h-10`），切换 `lg` 36px（`h-9`）；图标按钮 `size-8` / `size-7`；图标默认 16px。
- 圆角：`rounded-base` / `rounded-sm` 4px，`rounded-md` 6px（按钮、输入、卡片、弹窗、表格容器默认），`rounded-lg` 8px，`rounded-xl` 12px，胶囊 `rounded-full`，`rounded-xs` 2px。

## 5. 组件规范

通用规则：优先复用 `components/ui/`（shadcn，CLI 管理）与 `components/common/`；`className` 只负责布局，条件类用 `cn()`；不用 `space-x-*` / `space-y-*`，用 `flex gap-*`；等宽高用 `size-*`。

### 按钮（`ui/button.tsx`）

- 变体：`default` 主色实心；`secondary` 灰底；`outline` 白底描边轻阴影；`ghost` 无底 hover 灰底；`destructive` 红底白字；`link` 文字链接；本地变体 `link-danger` 用于行内危险删除。
- 状态：`focus-visible` 2px `outline-ring` 描边、偏移 2px；禁用 50% 不透明且不可点击；过渡约 150ms。
- 表单/页面主操作放 `PageHeader` 右侧；批量操作放浮动气泡条；不新造按钮样式。

### 卡片与容器（`ui/card.tsx`）

- `rounded-md` + 1px `border` + `shadow-sm`，头部/内容左右 `px-5`，纵向 `gap-4`，标题区 `gap-1.5`。
- 仅用于概览统计卡、图表卡与登录卡片；表格页不套 `Card`，直接由带边框的表格容器承载。
- 优先用空隙 + 1px 分隔线组织信息，避免卡片套卡片。

### 输入与表单（`ui/field.tsx` + 表单组件）

- 输入框 `h-8`、`rounded-md`、1px `input` 描边、`placeholder` 用次级灰、`shadow-xs`；聚焦 2px 焦点环；无效时描边转危险红。
- 统一 `FieldGroup` + `Field`：标签 14px 中等字重、与控件间距 8px；说明 14px 灰色；错误文案内联显示在字段下方（不用 toast），用 `aria-invalid` + `data-invalid` 驱动样式。
- 搜索/筛选工具栏：搜索框 `w-full sm:w-56 lg:w-64`（`sm` 及以上 224–256px），与分面筛选、重置按钮同排，小屏自动换行。

### 表格（`data-table/data-table-view.tsx`）

- 容器 `rounded-md` + 1px 描边，内部可横向滚动；表头高 40px，单元格内边距 8px（单行行高约 36px），行底 1px 分隔线；悬停行与选中行切换 `muted` 底。
- 分页条吸底（sticky bottom，95% 页面底 + 背景模糊）。
- 工具栏：搜索 + 分面筛选 + 重置 + 右侧视图选项；批量操作使用浮动气泡条。
- 长文本（URL、名称）截断并加 `title` 悬停提示；数值/计数用 `tabular-nums` 按语义对齐。

### 状态、反馈与弹窗

- 空态：`StateEmpty`（`Empty` 封装，居中容器；图标置于 32px `bg-muted` 圆角底，14px 中等标题 + 14px 灰色描述；`compact` 用于抽屉/折叠区/面板内并缩小图标与字号）。
- 加载态：`StateLoading` 或 4 行 32px 高 `Skeleton`（`bg-accent` + `animate-pulse`，6px 圆角）。
- 错误态：`StateError` / `Alert`，危险变体为红字 + `bg-card` 底，成功/警告用软底（浅色 12% / 深色 18% 混色）。
- 弹窗：`DialogContent` 最大高 85vh 可滚动，默认 `max-w-lg`，小屏留 16px 边距；宽弹窗用 `--dialog-width-wide` / `--dialog-width-wider`（`min(92vw, 40rem)` / `min(92vw, 44rem)`）。危险操作走 `ConfirmDialog`（基于 `AlertDialog`，默认 `max-w-lg`；当前未设 85vh 限高与内部滚动）。
- 全局反馈：`notify`（sonner），不各自封装 toast。
- 弹窗标题 `DialogTitle` 18px / 600；焦点管理、`Escape` 关闭与遮罩点击遵循 `ui/dialog.tsx` 既有行为。

### 导航壳层

- 默认布局为 `variant=inset`、`collapsible=icon`（cookie 持久化）：桌面侧栏展开 256px（16rem），折叠为图标栏（图标宽度 3rem，含 1rem 间距后约 64px）；<768px 退化为 288px 覆盖抽屉并带遮罩，导航后自动关闭；`Ctrl/Cmd+B` 切换。
- 侧栏与页面同为 `background` 底色，无 1px 右侧描边；主内容 `SidebarInset` 通过 `m-2`（左缘贴齐）、`rounded-xl` 与 `shadow-sm` 形成内嵌分区。菜单项高 32px、6px 圆角、图标 16px + 8px 间距；hover 与选中均用 `accent`，选中加中等字重；分组标题小号灰色（`text-sidebar-foreground/70`）；折叠态用 Tooltip / 下拉菜单。
- 顶栏固定高 64px、sticky（`z-overlay`），滚动超过 10px 后出现轻阴影与 20% 背景模糊；仅放侧栏开关、搜索入口（含 ⌘K 提示）、主题切换。页面标题不放顶栏，常规页由 `PageHeader` 承担（主从页由左列 `h1` 承担）。

### 领域组件

- **`MasterDetailLayout`**：用于接口方案、直播方案页。左列 224–288px 可滚动（`sm:w-56` / `lg:w-72`，小屏占满宽度），条目两行（14px 中等标题 + 12px 等宽灰色副标题），1px 分隔线，选中项 `muted` 底（`sm` 及以上），hover/聚焦显露危险色删除按钮（粗指针设备常显）；右侧详情/编辑区；<640px 列表与详情切换为单屏覆盖并带返回按钮。
- **`CollapsibleSection`**：4px 圆角（`rounded-base`）+ 1px 描边，标题行约 32px，箭头旋转过渡约 150ms，可附计数/弱提示；支持 `bare`（嵌入 divide-y 容器）与 `detail`（仅箭头可点）形态。
- **JSON/配置原文查看**：JSON 用 `JsonViewThemed`（`@uiw/react-json-view`，随 light/dark 主题切换，12px）；原文/纯文本用 `CodeBlock` 等宽块；最大高 416px（`--code-view-max-height`）或 512px（`--code-view-max-height-tall`）可滚动，放在可折叠区块或抽屉/弹窗内。
- **Storybook**：共享组件与布局组件需在 `apps/admin/src/stories/` 下按 `ui/`、`common/`、`layout/` 镜像目录提供故事（token 故事位于根目录）；仅本地脚本，不接 CI/部署，不替代 E2E。

## 6. 页面布局

- 整体壳层：左侧 Sidebar + `SidebarInset`；主内容放 `Main`（`px-4 py-6`，内容容器 ≥`7xl` 时居中限宽 `max-w-7xl`，可传 `fluid`；`fixed` 模式用于主从对话布局锁定高度内部滚动）。
- 标准纵向结构：`PageShell`（Header + Main）→ `PageHeader`（标题 + 描述 + 右侧操作）→ 内容 `flex flex-col gap-4 sm:gap-6`。
- 六类页面骨架：概览、表格管理、卡片网格、侧栏导航双栏（设置/解析）、详情页、主从对话双栏（chats）；新页面先归类再套对应骨架。
- 概览页：统计卡 `grid gap-4 sm:grid-cols-2 lg:grid-cols-4`；图表卡 `grid-cols-1 gap-4 lg:grid-cols-2`，图表固定高 280px，坐标轴 12px 用 `muted-foreground`，tooltip 用 `background`/`border`。
- 断点沿用 Tailwind 默认（`sm` 640 / `md` 768 / `lg` 1024 / `xl` 1280 / `2xl` 1536），主内容另有 `@7xl/content` 容器查询限宽；移动优先：默认单列，逐级加列。
- 对齐：标题区左对齐、右侧操作右对齐两端分布；卡片标题左、图标/操作右；表单标签在输入框上方；描述超长截断并保留 `title`。

## 7. 响应式与可访问性

- 筛选/工具栏与页面操作区允许 `flex-wrap`；表格与分栏在窄屏退化为单列或覆盖面板。
- 移动端（<768px）：侧栏变抽屉，输入控件字号 16px，触控目标保持整行可点（菜单项 32px、列表项约 48px）。
- 所有交互控件有可见 `focus-visible` 状态，图标按钮必须有 `aria-label`；不用颜色作为唯一信息载体（配合图标/文字）。
- 粗指针设备（`pointer-coarse`）下悬停才出现的操作常显。

## 8. 禁止项速查

- 禁止：裸色值、Tailwind 调色板硬编码、白名单外的组件内 `dark:` 覆盖、手写 `z-50` 等魔法层级数值（局部层叠 `z-10` / `z-20` 除外）。
- 禁止：大圆角胶囊按钮、重阴影/发光、渐变、玻璃拟态营销页、装饰插画、超过 24px 的展示标题。
- 禁止：为单页重写一套按钮/表单/空态/弹窗/toast；手写 shadcn 已有组件的等价 markup。
- 禁止：用 `space-x-*`/`space-y-*`、用固定宽高代替 `size-*`、把非布局类塞进 `className` 拼接。
- 禁止：改动无对应验收覆盖时运行 E2E。

## 9. 交付前检查清单

- [ ] 页面套用了正确的骨架与 `PageShell` / `PageHeader` / `Main`，间距使用 4px 刻度与 `gap-*`。
- [ ] 组件来自 `components/ui/`、`components/common/`、`components/data-table/`，缺省组件已用 shadcn CLI 补齐。
- [ ] 只使用语义 token；浅/深模式均正常，无裸色值与白名单外的 `dark:` 覆盖。
- [ ] 字号/字重/圆角/控件高度落在规范内，数字列使用 `tabular-nums`。
- [ ] 空态、加载态、错误态、表单校验、危险确认与通知均复用统一模式。
- [ ] 工具栏可换行，移动端侧栏/表格/主从布局退化正确，输入框在移动端为 16px。
- [ ] 交互控件有焦点样式与可访问名称；新增共享组件提供 Storybook 故事。
- [ ] 已运行 `pnpm check`、`pnpm build`、`pnpm test`（涉及已有端到端覆盖的行为时再跑 `pnpm test:e2e`）。
