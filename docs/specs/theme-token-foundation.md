# 规格：主题/token 底座与深色模式

## 问题陈述

管理端（`apps/admin`）已用票 18 换到手写 shadcn 风格组件，形成「锌灰极简」主题，但主题基础设施仍不完整：所有 token 堆在单个 `src/index.css` 里，没有独立的主题文件；CSS 只覆盖浅色，缺少 `.dark` 变量与 `@custom-variant dark` 的实际支撑；主题运行时依赖 `next-themes`，但应用入口从未挂载它的 Provider，`components/ui/sonner.tsx` 的 `useTheme()` 一直取默认值。维护者后续要做「主题更换」功能（至少浅色/深色切换，远期可能多套配色），若现在不改底座，届时这些缺失都得补，且要重新回归全站视觉。

项目参照物是 `shadcn-admin`：它把 CSS 拆成 `styles/index.css` + `styles/theme.css`，用 cookie 持久化的 `ThemeProvider` 管理 light/dark/system，并把全量 Storybook 接入主题。本规格要求把这套底座迁移过来，但**保留现有浅色配色与字体**，不改视觉语言、不动布局壳与业务页面。

## 解决方案

保留 `index.css` 现有的全部浅色色值与 system-ui 字体栈，按 shadcn-admin 的结构拆分 CSS、补齐 `@layer base` / `@utility` / 折叠动画、补齐 `.dark`（用同一套锌灰阶反转派生，浅色零改动）与基于 cookie 的 `ThemeProvider`；把 sonner 的主题来源切到新 Provider 并移除 `next-themes`；Storybook 加 ThemeProvider decorator，让 story（写下时 33 个，当前 35 个）可在明暗两套下验证。同步修订 ADR-0009 与视觉规格中「不做深色/仅浅色」的约束。

分四批实施，每批独立可验收；只做底座，不开设置页切换 UI、不做布局壳、不改业务页面。

## 用户故事

1. 作为开发者，我希望 token 集中在独立的主题文件里，以便调主题只需改一处。
2. 作为开发者，我希望 CSS 结构与 shadcn-admin 对齐，以便 shadcn CLI 与组件升级有单一来源。
3. 作为维护者，我希望浅色色值一个都不变，以便本次改造在浅色下零视觉回退。
4. 作为管理员，我希望深色模式下仍是同一套锌灰视觉，以便切换主题不突兀。
5. 作为管理员，我希望主题选择写入 cookie，以便刷新页面后仍保持上次主题。
6. 作为维护者，我希望 sonner 的 `useTheme` 来自真正挂载的 Provider，以便不再拿到默认值 `system`。
7. 作为维护者，我希望移除 `next-themes`，以便主题来源唯一、没有两套并存的实现。
8. 作为开发者，我希望全量 Storybook story 在明暗两套下各渲染一遍，以便主题回归一眼可见。
9. 作为开发者，我希望设置页做主题切换时只需调用 `useTheme`，以便不用重做底座。
10. 作为开发者，我希望远期增加多套配色时只需覆盖同名 CSS 变量，以便组件无需改动。
11. 作为维护者，我希望 ADR 与视觉规格同步更新，以便文档与实现一致、不留过时约束。
12. 作为维护者，我希望每批迁移可独立构建与验收，以便问题能定位到具体批次。
13. 作为维护者，我希望组件与页面没有硬编码色值，以便主题变更能覆盖全站。
14. 作为开发者，我希望保留现有 14px 字号、系统字体栈与 `.tabular-nums`，以便既有排版不变。
15. 作为维护者，我希望不引入新的测试框架，以便沿用既有验收入口即可。

## 实现决策

1. **文件结构**：新建 `apps/admin/src/styles/theme.css`（`:root` + `.dark` + `@theme inline`）与 `apps/admin/src/styles/index.css`（样式入口），删除 `src/index.css`。原文件中「shadcn CLI 会重写变量、操作后要恢复自定义色值」的警告搬到主题文件顶部。
2. **浅色 token**：`:root` 中的色值逐字保留；`@theme inline` 保留 `--font-sans` 系统字体栈、14px 正文与 `.tabular-nums`。`components.json` 只把 `tailwind.css` 指向新入口，`style` 与 `baseColor` 保持不变。
3. **圆角**：保留 `--radius: 0.25rem`（4px）不动；只补齐 shadcn 的 `--radius-sm/md/lg/xl` 派生命名，现有组件圆角观感不变。
4. **深色 token**：新增 `.dark` 块，用现有锌灰阶反转派生（背景 `#18181b`、前景 `#fafafa` 等），不引入新色相，浅色变量一个不改。保留 `@custom-variant dark (&:is(.dark *))`。
5. **base / utilities / 动画**：按 shadcn-admin 补齐 `@layer base`（细滚动条、按钮光标、移动端字号、body 语义色）、`@utility container` / `no-scrollbar`、`CollapsibleContent` 的 `slideDown`/`slideUp` 动画；折叠动画相关样式属于基础设施，即使当前未使用也一并补齐。`faded-bottom` 因当前未使用且依赖超范围的 `rounded-b-2xl`，已在 #158 清理。
6. **主题运行时**：新建 `src/lib/cookies.ts` 与 `src/context/theme-provider.tsx`（照搬 shadcn-admin 结构：light/dark/system、cookie `vite-ui-theme`、`useTheme`）。应用入口用 `ThemeProvider` 包住根组件与 Toaster。
7. **sonner**：`components/ui/sonner.tsx` 的 `useTheme` 改从新 Provider 导入；确认无其他引用后从依赖中移除 `next-themes`。
8. **Storybook**：`preview.ts` 的样式导入改指新入口，并加 ThemeProvider decorator；`tokens.stories.tsx` 补深色一组，数值仍从 CSS 变量运行时读取，不硬编码。
9. **文档**：修订 ADR-0009 与 `docs/specs/visual-design-system.md`，删除「不做深色模式 / 仅浅色」约束，记录新的文件结构与 token 约定。
10. **范围边界**：不改布局壳（Sidebar / Header / 命令面板）、不改 hash 路由、不改 17 个业务页面、不改后端 API / 数据模型 / 配置输出、不接 CI/部署。

## 测试决策

- 好测试的标准：只验证外部可观察行为——构建是否通过、CSS 变量在明暗两套下是否可读且语义正确、cookie 是否写入、`<html>` 是否挂上正确的主题 class；不验证实现细节或类名拼接方式。
- **主 seam（唯一新增）**：现有 Storybook。`tokens.stories.tsx` 是现成的运行时 CSS 变量读取 seam，扩展为明暗两组；组件 story（规格写下时 33 个，当前 34 个，另加 1 个 token story 共 35 个）通过 decorator 在两套主题下各渲染一次。不新增测试框架。
- 静态门禁：`pnpm --filter @tvbox-hub/admin build` 与 `build-storybook`；grep 检查组件/页面无硬编码色值（`#hex`、`bg-*-500` 等）、全仓无 `src/index.css` 残留引用。
- 回归门禁：复用 `apps/e2e` 既有旅程，不加新 E2E 用例。
- 视觉基线：token story 浅 / 深用于本地人工预览；自动视觉回归基线见 ADR-0015（关键页浅 / 深色截图）。

## 范围外

- 设置页的主题切换 UI（留给后期票；底座已提供 `useTheme` + cookie 持久化）。
- 字体切换 / FontProvider / Inter、Manrope 字体文件。
- 布局壳迁移（shadcn-admin 的 Sidebar、sticky Header、命令面板、top-nav）。
- 17 个业务页面的视觉迁移。
- 后端、API、数据模型与配置输出变更。
- CI / 部署接入。

## 进一步说明

- 四张子票为线性链：CSS 拆分 → base/utilities/动画 → 深色与主题运行时 → 文档与验收收口。前一批不绿，后一批不开工。
- 远期「多套配色」可用 `[data-theme='xxx']` 覆盖同名 CSS 变量实现，组件无需改动；本次只落结构，不预设具体配色。
- 规格确认后出子票；收到明确的「开工」指令才开始实现。

---

## 后续：背景规范对齐 shadcn-admin（ADR-0010）

本规格描述的是票 120–122 的底座建设（保留 hex 色值、建立 `--surface` 双轨）。后续 ADR-0010 对背景体系做了修订，当前权威约定如下：

| 项             | 本规格原约定                                              | 当前约定（ADR-0010）                                                       |
| -------------- | --------------------------------------------------------- | -------------------------------------------------------------------------- |
| 色值格式       | hex                                                       | 全量 OKLCH，色值照搬 shadcn-admin（slate 系），不再保留锌灰色值            |
| 背景令牌       | `--background` / `--surface`，`--card`/`--popover` 为别名 | 无 `--surface`；`--card`/`--popover` 为真令牌                              |
| 深色背景层级   | `background` / `surface` 两级                             | `background` → `card` → `popover` 三级亮度递进                             |
| sidebar 令牌   | 两套硬编码 hex                                            | 基础令牌别名，仅 `:root` 定义                                              |
| 业务扩展 token | 保留                                                      | 保留语义，值映射到目标色板（目标无对应令牌的 ok/warning 沿用通用色）       |
| 页面级背景     | 未明文约定                                                | 页面根不设背景，内容区继承 `bg-background`，用 Card/语义令牌承载           |
| 硬编码白名单   | 无                                                        | `bg-black/50`、`text-white`、shadcn 默认 `dark:` 变体、预览色板 `bg-white` |
| JSON 语法主题  | 固定 `lightTheme`                                         | `components/common/json-view.tsx` 按 `resolvedTheme` 切换 light/dark       |

验收按 ADR-0010：`pnpm build` + grep 无硬编码颜色（白名单除外）+ 背景令牌结构核对；不跑 E2E、不更新视觉基线截图。
