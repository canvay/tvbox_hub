# ADR-0015：用 Storybook 作为组件目录与视觉规范活文档

- 状态：Accepted（原编号 ADR-0010，与「背景规范对齐 shadcn-admin」重号，2026-12-23 改为 ADR-0015）
- 日期：2026-12-18
- 相关：`docs/specs/storybook-component-preview.md`、`docs/specs/storybook-stories-separate-dir.md`、ADR-0009、GLOSSARY「组件目录（Storybook）」

管理端有 25 个 `components/ui/` 标准组件与 7 个有 UI 的 `components/common/` 共享组件，但视觉规范只能靠静态文档查看，没有可交互的组件浏览器。决定在 `apps/admin` 内用 `@storybook/react-vite` 搭建 Storybook 11 组件目录，覆盖上述组件并附一页设计 token 可视化，作为 ADR-0009 的可视化补充；仅本地脚本，不接 CI/部署，不替代 Playwright 视觉基线。

## Considered Options

- **独立 `apps/storybook` app**：边界更干净，但组件都在 admin，跨 app 引用脆弱；admin 的 tsconfig 独立不继承 base，还需复制配置。放弃。
- **放进 `apps/admin`**：复用现有 Vite alias、Tailwind 4 插件与 `index.css`，零跨 app 成本。采用。
- **story 与组件 co-locate**：符合 Storybook 惯例，但让 CLI 独占的 `ui/` 混入非实现文件，需要 GLOSSARY 例外规则。改为在 `src/stories/` 建镜像目录集中管理，`ui/` 保持纯实现文件，无需例外规则。
- **`react-docgen` 回退**：TS 7.0 缺编译器 API 时 Storybook 11 会降级到 babel 版 docgen，Props 表格覆盖不全。曾因此搁置本任务；先把 TS 升到 7.1.2（票 110/111），改用 `docgenSpecifier: '@typescript/native'` 走原生 docgen。

## Consequences

- 新增 devDependencies、`.storybook/` 配置与 `storybook` / `build-storybook` 脚本；admin 依赖变重，但不影响生产构建。
- story 与组件实现物理分离，`shadcn add` 不会触达 story 文件，无需例外规则或事后核实。
- Token 可视化 story 从 `index.css` 变量读取，不复制 token 定义，保持单一来源。
