# 规格：Storybook story 独立目录管理

## 问题陈述

引入 Storybook 时把 33 个 `*.stories.tsx` 与组件实现 co-locate 在同一目录（`components/ui/` 25 个、`components/common/` 7 个，外加 1 个 token story）。story 不是应用的运行时代码，却混在组件目录里，侵入性强：浏览组件实现时被预览代码干扰，`shadcn add` 等 CLI 还需要专门的例外规则来避免覆盖 story。维护者希望把 story 集中到独立目录，与项目原有功能文件分离。

## 解决方案

在 `apps/admin/src/stories/` 建立 story 专用目录，内部镜像组件结构（`ui/`、`common/`，token story 放根目录）。把全部 33 个 story 迁入，story 内对组件的相对导入改为 `@/` 别名导入；Storybook 的 stories glob 收窄为该专用目录。同步清理术语表与规格中「co-locate / CLI 例外」相关表述。仅调整文件位置与接线，不改 story 内容、不改组件实现、不接 CI/部署。

## 用户故事

1. 作为开发者，我希望 story 集中在独立目录，以便组件目录只保留实现文件、不被预览代码干扰。
2. 作为开发者，我希望 story 目录镜像 ui/common 结构，以便按组件名快速定位对应 story。
3. 作为维护者，希望 story 不再与组件同目录，以便 `shadcn add` 等 CLI 无需例外规则也不会覆盖 story。
4. 作为开发者，我希望 story 对组件的导入改用 `@/` 别名，以便移动后路径稳定、不依赖相对层级。
5. 作为开发者，我希望 Storybook 只扫描专用目录，以便 story 来源单一、可预测。
6. 作为维护者，我希望规格与术语表同步更新，以便文档与代码一致、不留下过时的 co-locate 约定。
7. 作为开发者，我希望迁移分批进行且每批可独立验证，以便任何时刻 `build-storybook` 都能通过。
8. 作为开发者，我希望 story 内容与变体覆盖保持不变，以便这次变更不削弱组件目录的既有能力。
9. 作为维护者，我希望不改组件实现、不改视觉规范 token，以便评审范围足够窄。
10. 作为开发者，我希望保留本地脚本验收入口，以便不改变既有开发流程。

## 实现决策

1. **位置**：`apps/admin/src/stories/`，不放到 `src` 外（避免 tsconfig/Vite alias 额外接线，沿用现有 `@/` 别名覆盖）。
2. **结构**：目录镜像组件分类——`stories/ui/`、`stories/common/`；`tokens.stories.tsx` 放在 `stories/` 根。不额外做更深层嵌套。
3. **迁移方式**：采用 expand–contract 顺序。当前 glob `../src/**/*.stories.@(ts|tsx)` 已同时匹配新旧位置，因此分批迁移期间 Storybook 始终可用；全部迁移完成后再把 glob 收窄为 `../src/stories/**/*.stories.@(ts|tsx)`。
4. **导入**：story 内对组件的相对导入（如 `./button`）统一改为 `@/components/...` 别名导入，消除对目录层级的依赖。
5. **文档**：更新 GLOSSARY「组件目录（Storybook）」术语与 `docs/specs/storybook-component-preview.md` 决策 #4，删除「co-locate / CLI 例外」相关表述；ADR-0015 若含位置描述则同步更新。
6. **范围**：只移动 story 文件、改 glob 与导入；不改 story 内容/变体、不改组件实现、不改 `index.css` token、不接 CI/部署。
7. **验收 seam**：沿用 admin 的 `build-storybook` 脚本作为唯一验收入口，不引入新测试框架。

## 测试决策

- 好测试的标准：只验证外部可观察行为——Storybook 能否构建、story 是否覆盖目标组件；不验证 story 内容细节或文件内部实现。
- Seam：`pnpm --filter @tvbox-hub/admin build-storybook`，沿用既有验收入口。
- 验收：构建通过；`src/stories/` 下 story 数量与迁移前一致（当时 33 个；当前 35 个，因后续增补 3 个 layout story、Toaster story 由 2 合 1）；组件原目录不再有 `*.stories.tsx`；不跑 E2E（视觉基线仍由既有 Playwright 用例负责）。

## 范围外

- 不改 story 内容、变体与 meta 配置（title 等）。
- 不改组件实现、不改视觉规范 token、不改业务源码。
- 不把 Storybook 接入 CI/部署。
- 不启用 a11y/test addon。

## 进一步说明

- 规格确认后出子票；收到明确的「开工」指令才开始实现。
