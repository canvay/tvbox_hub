# 规格：Storybook 组件预览（搁置）

> 状态：**搁置**。先完成 `docs/specs/typescript-7.1-upgrade.md`，再重启本任务。
> 搁置原因：TS 7.0.2 缺少编译器 API，Storybook 11 的 Controls / Docs args table 会降级到 `react-docgen`，表格覆盖不全；先把 TS 升到 7.1.2 再用原生 docgen。

## 问题陈述

管理端有 25 个 `components/ui/` 标准组件、7 个有 UI 的 `components/common/` 共享组件，但仓库没有组件浏览器，视觉规范（ADR-0009）只能靠静态文档查看。希望引入 Storybook 作为组件目录与视觉规范活文档，让开发者能浏览组件及其变体。

## 已定决策（Q1–Q3）

1. **定位**：组件目录 + 视觉规范活文档，给开发者浏览标准/共享组件及变体，作为 ADR-0009 的可视化补充；**不替代** Playwright 视觉基线（回归仍归 E2E）。
2. **范围**：覆盖 `components/ui/` 全部 25 个 + `components/common/` 中 7 个有 UI 的组件（PageHeader、FilterBar、DataTable、DetailSection、StatusBadge、States、ConfirmDialog）；不做 9 个领域组件；`notify.ts` / `index.ts` 无 UI 不计入。
3. **形态与位置**：放进 `apps/admin`（`.storybook/` + `storybook` 脚本），用 `@storybook/react-vite`，复用 admin 现有的 Vite alias（`@/`→`src/`）、Tailwind 4 插件与 `index.css`。不新建独立 app。

## 未决决策（重启时需继续拷问）

- **Q4 story 文件放置与 CLI 治理冲突**：建议 co-locate `*.stories.tsx`，修订 GLOSSARY 例外说明（CLI 独占的是组件实现文件）。
- **Q5 部署方式**：建议仅本地脚本，不接 CI/部署。
- **Q6 token 可视化**：建议加「设计 token」story，从 `index.css` 变量渲染色板/间距/圆角/层级。
- **Q7 TS 7.0 文档生成**：本规格搁置即因该项；TS 升级后改为 `docgenSpecifier: '@typescript/native'`，无需再走回退。
- **Q8 文档沉淀**：建议写 ADR-0010 记录取舍；是否写待重启确认。
- addon 默认：最小配置（essentials + docs），不启用 a11y/test，除非重启时另有要求。

## 已核实事实

- Storybook 11（2026-12-01 发布，最新 11.0.2）支持 Vite 8 / React 19 / Tailwind v4；Tailwind v4 通过复用 admin 的 `vite.config.ts` 自动生效，story 中单独出现的工具类名需 `@source` 指令。
- Storybook 11 的 `docgenServer` 依赖 TypeScript 编译器 API：TS 7.0 不支持，TS 7.1+ 支持（设 `docgenSpecifier: '@typescript/native'`）；Storybook 10 不支持 TS 7 且不会回溯修复。

## 进一步说明

- 本规格只留痕，不授权实现。重启需重新走拷问流程并明确「开工」。
