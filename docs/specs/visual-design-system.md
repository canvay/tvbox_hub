# 视觉规范与组件治理规格

## 问题描述

管理端（`apps/admin`）经过票 18 已从 Ant Design 换成手写 shadcn 风格组件，形成「锌灰极简」主题。配色可以接受，但 17 个页面各自为政：同样的操作在不同页面用不同按钮样式与尺寸，表格、筛选栏、详情分区、状态标签、加载与空态各写各的，既不好看也难复用。仓库没有 `components.json`，`components/ui/*` 是手抄组件，无法用 shadcn CLI / skill 统一管理，本地变体与规范版正渐行渐远。我希望建立一套视觉规范：统一组件、布局与交互，提高复用，并让后续维护走 shadcn CLI + skill。

## 解决方案

保留「锌灰极简」视觉语言（浅色配色不变），建立设计 token 体系并让所有组件只引用 token；正式接入 shadcn CLI（`components.json`），把 `ui/` 交给 CLI、`common/` 放自建跨页共享组件；抽取 PageHeader、FilterBar、DataTable 等共享模式，按批次迁移全部页面，每批以构建、E2E 与截图基线验收。主题底座另见 `docs/specs/theme-token-foundation.md`：深色以 `.dark` 反转派生提供，由 cookie 持久化的 ThemeProvider 管理，设置页切换 UI 留后期实现。不做视觉重做、不改后端。

## 用户故事

1. 作为管理员，我希望每个页面的标题区长得一样（标题、描述、右侧操作），以便快速理解页面结构。
2. 作为管理员，我希望列表页的搜索、筛选、批量操作、刷新位置一致，以便不用重新找入口。
3. 作为管理员，我希望表格在各页的列头、行高、对齐、分页、空态一致，以便扫读效率稳定。
4. 作为管理员，我希望详情页的「查看/编辑」分区在各页一致，以便内容布局可预测。
5. 作为管理员，我希望健康状态、连通性状态等标签用同一套视觉，以便颜色含义统一。
6. 作为管理员，我希望加载、空数据、错误反馈在各页表现一致，以便明确知道系统状态。
7. 作为管理员，我希望危险操作统一用确认弹窗，以便不会误删。
8. 作为管理员，我希望成功/失败反馈统一走 `sonner`，以便反馈位置与时长一致。
9. 作为维护者，我希望 `components/ui/` 由 CLI 管理、缺失组件用 `add` 补，以便升级与复用有单一来源。
10. 作为维护者，我希望 `components/common/` 放自建共享组件且不与 `ui/` 混放，以便 `shadcn add` 不覆盖业务组件。
11. 作为维护者，我希望本地自定义变体（如 `link-danger`）在对齐规范版时被保留，以便既有交互不回退。
12. 作为维护者，我希望颜色/间距只出现在 token 定义处，以便调主题只需改一处。
13. 作为维护者，我希望每批迁移可独立验收（构建 + E2E + 截图），以便问题能定位到具体批次。

## 实现决策

### 视觉 token

- 沿用 `apps/admin/src/styles/theme.css` 现有 CSS 变量名；补齐 shadcn 标准别名，映射到现有色值：`--card` / `--card-foreground` / `--popover` / `--popover-foreground` / `--destructive` / `--input` / `--secondary` / `--secondary-foreground` 等。深色在 `.dark` 块中用同一套锌灰阶反转派生，浅色值不变。
- 新增 token：间距（4px 刻度，如 `--space-1`…`--space-8`）、字号/行高、圆角、阴影、层级（z-index）。具体命名在票 1 中定稿并写入 ADR-0009 的 token 表。
- 组件禁止硬编码色值与间距；语义色优先（`bg-primary`、`text-muted-foreground`、`text-destructive`），状态用 `Badge` 变体而非裸色类。

### shadcn CLI 治理（见 ADR-0009）

- 在 `apps/admin` 用 `pnpm dlx shadcn@latest init --base radix --preset <中性风格> --force --no-reinstall` 写配置与变量，**保留现有组件文件**。
- `components/ui/` 归 CLI；`components/common/` 归自建共享组件；现有 `src/components/*.tsx` 领域组件不迁移。
- 缺失组件用 `pnpm dlx shadcn@latest add <name>` 补齐；对齐现有组件用 CLI 的 smart-merge 流程逐个合并，保留 `link-danger` 等本地变体。
- 当前 CLI 以 `--preset`（如 `nova`、`vega`）替代旧的 `--style new-york`；实际风格在开工时按 CLI 可用列表选取并回填 ADR。

### 共享模式（`components/common/`）

| 模式                         | 职责                                              | 复用点        |
| ---------------------------- | ------------------------------------------------- | ------------- |
| PageHeader                   | 标题 + 描述 + 右侧操作区                          | 全部 17 页    |
| FilterBar / Toolbar          | 搜索、筛选、批量操作、刷新                        | 列表页        |
| DataTable 封装               | 列定义、排序、空态、分页（接 `table-pagination`） | 列表页        |
| DetailSection                | 详情页查看/编辑分区布局                           | 详情页        |
| StatusBadge                  | 健康/连通性等状态标签一致化                       | 列表与详情    |
| Empty / Loading / Error 状态 | 统一空态、加载骨架、错误反馈                      | 全站          |
| ConfirmDialog                | 危险操作确认（`alert-dialog` 用法统一）           | 删除/批量操作 |
| Toast 规范                   | `sonner` 成功/失败格式统一                        | 全站          |

### 交互与样式规则（遵循 shadcn skill 的 critical rules）

- **实现 UI 时尽量复用组件并使用 shadcn UI 组件库**：先查 `components/ui/` 与 `components/common/` 有无现成组件，再用 shadcn CLI 补齐缺失项，不手写等价 markup。
- `className` 只管布局，不改颜色/字号；用 `cn()` 合并条件类；无 `space-x-*` / `space-y-*`，用 `flex gap-*`；等宽高用 `size-*`；用 `truncate`；不手写 `dark:` 覆盖与 overlay 的 `z-index`。
- 表单用 `FieldGroup` + `Field`；2–7 个选项用 `ToggleGroup`；输入内按钮用 `InputGroup`；校验用 `data-invalid` + `aria-invalid`。
- `Dialog` / `Sheet` 必须有 `Title`（可 `sr-only`）；`Card` 用完整组合；按钮无 `isPending`/`isLoading`，用 `Spinner` + `disabled` 组合。
- 空态用 `Empty`、加载用 `Skeleton`、提示用 `Alert`、分隔用 `Separator`、标签用 `Badge`——不手写等价 markup。

### 范围与分批

1. **底座**：token + `components.json`（CLI init）+ 补齐标准组件 + 共享组件骨架。
2. **列表页迁移**：各资源列表/方案/频道/外部源等页接 PageHeader + FilterBar + DataTable + 状态/空态。
3. **详情页与表单页迁移**：详情页接 DetailSection + ConfirmDialog + Toast；表单页按 Field 规范。
4. **收口与回归**：构建 + E2E + 截图基线 + grep 无硬编码色值/间距；`Blocked by` 前置票。

## 验收标准

- `apps/admin/components.json` 存在，`pnpm dlx shadcn@latest info --json` 能列出组件；`ui/` 内组件均由 CLI 管理。
- `components/common/` 中包含上表全部共享模式，且至少被两个以上页面实际复用。
- 管理端全部 17 页完成迁移；同类元素（按钮、表格、筛选、状态、加载、空态、反馈）跨页一致。
- `pnpm build` 通过；`pnpm test:e2e` 既有旅程全绿；关键页新增截图基线。
- grep 检查：`components/` 与 `pages/` 中无硬编码色值（如 `#hex`、`bg-*-500`）、无散落间距魔数（应走 token）。
- 本地自定义变体（`button` 的 `link-danger`、`size` 等）在对齐后仍保留。

## 非目标

- 不重做视觉语言、不引入品牌色；深色只做同色系反转派生，不做多套配色。
- 不做设置页主题切换 UI、不做字体切换、不做布局壳迁移（见 `docs/specs/theme-token-foundation.md`）。
- 不改后端、API、数据模型与配置输出。
- 不一次性大爆炸改完全部页面，按批次可独立验收。
