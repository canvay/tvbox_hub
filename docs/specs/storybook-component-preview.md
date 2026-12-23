# 规格：Storybook 组件预览

## 问题陈述

管理端有 25 个 `components/ui/` 标准组件、7 个有 UI 的 `components/common/` 共享组件，但仓库没有组件浏览器，视觉规范（ADR-0009）只能靠静态文档查看。希望引入 Storybook 作为组件目录与视觉规范活文档，让开发者能浏览组件及其变体。

## 解决方案

在 `apps/admin` 内用 `@storybook/react-vite` 接入 Storybook 11，复用 admin 的 Vite alias、Tailwind 4 插件与 `index.css`；story 集中放在 `apps/admin/src/stories/`（镜像 `ui/` 与 `common/` 结构），与组件实现分离，并加一个设计 token story。仅本地脚本，不接 CI/部署。文档沉淀为 ADR-0015 与 GLOSSARY 术语。

## 用户故事

1. 作为开发者，我希望有一个组件目录，能浏览所有标准/共享组件及其变体，作为 ADR-0009 的可视化补充。
2. 作为维护者，我希望视觉回归仍归 Playwright 视觉基线，不被 Storybook 替代。
3. 作为开发者，我希望 story 集中在专用目录并镜像组件结构，便于按组件名发现与维护。
4. 作为维护者，我希望 story 不与组件实现同目录，使 `shadcn add` 的 CLI 治理无需例外规则。
5. 作为开发者，我希望在本地用脚本启动 Storybook，不引入 CI/部署负担。
6. 作为开发者，我希望有一页设计 token 可视化，让色板/间距/圆角/层级可见。

## 实现决策（已定稿）

1. **定位**：组件目录 + 视觉规范活文档；不替代 Playwright 视觉基线（回归仍归 E2E）。
2. **范围**：`components/ui/` 全部 25 个 + `components/common/` 中有 UI 的共享组件（初始为 PageHeader、FilterBar、DataTable、DetailSection、StatusBadge、States、ConfirmDialog；#151 后 FilterBar 与 DetailSection 已删除，对应 story 同步移除）；不做 9 个领域组件；`notify.ts` / `index.ts` 无 UI 不计入。
3. **形态与位置**：放进 `apps/admin`（`.storybook/` + `storybook` / `build-storybook` 脚本），用 `@storybook/react-vite`，复用 admin 现有 Vite alias（`@/`→`src/`）、Tailwind 4 插件与 `index.css`。不新建独立 app。
4. **story 文件放置**：`*.stories.tsx` 集中在 `apps/admin/src/stories/`，镜像 `ui/` 与 `common/` 结构；Storybook 只扫描该目录，组件实现目录保持纯实现文件，无需 CLI 例外规则。
5. **部署**：仅本地脚本，不接 CI、不部署静态站。
6. **token 可视化**：加「设计 token」story，从 `index.css` 变量渲染色板/间距/圆角/层级。
7. **TypeScript 文档生成**：TS 已升到 7.1.2，设 `docgenSpecifier: '@typescript/native'` 走原生 docgen；不启用 `react-docgen` 回退。
8. **addon**：最小配置（essentials + docs），不启用 a11y/test。
9. **文档**：已写 ADR-0015 与 GLOSSARY 术语「组件目录（Storybook）」。

## 测试决策

- 好测试的标准：只验证外部可观察行为（Storybook 能否启动、能否构建、story 是否覆盖目标组件），不验证 story 内容细节。
- Seam：用 admin 新增的 `storybook` / `build-storybook` 脚本作为验收入口；不引入新测试框架。
- 验收：`pnpm --filter @tvbox-hub/admin build-storybook` 通过；story 文件数量覆盖范围内全部组件；不跑 E2E（视觉基线仍由既有 Playwright 用例负责）。

## 范围外

- 不做领域组件的 story、不把 Storybook 接入 CI/部署。
- 不改视觉规范、不改 `index.css` token、不改业务源码。
- 不用 Storybook 替代 Playwright 视觉基线。
- 不启用 a11y/test addon。

## 已核实事实

- Storybook 11（2026-12-01 发布，最新 11.0.2）支持 Vite 8 / React 19 / Tailwind v4；Tailwind v4 通过复用 admin 的 `vite.config.ts` 自动生效，story 中单独出现的工具类名需 `@source` 指令。
- Storybook 11 的 `docgenServer` 依赖 TypeScript 编译器 API：TS 7.0 不支持，TS 7.1+ 支持（设 `docgenSpecifier: '@typescript/native'`）；Storybook 10 不支持 TS 7 且不会回溯修复。项目已于 2026-12-18 升到 TS 7.1.2。

## 进一步说明

- 规格确认后已出子票；收到明确的「开工」指令才开始实现。
- **当前 story 规模**：共 33 个（`ui/` 24 + `common/` 5 + `layout/` 3 + 根目录 token 1）。本规格与 `storybook-stories-separate-dir.md` 中的「33」是初始范围（ui 25 + common 7 + token 1）；之后 `91af21f` 增补 3 个 layout story，Toaster 两个 story 收敛为 1 个，故 ui 现为 24；#151 删除 FilterBar 与 DetailSection 后 common 由 7 减为 5。
