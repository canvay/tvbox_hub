# 规格：TypeScript 7.0.2 → 7.1.2 升级

## 问题陈述

项目三个包（`apps/admin`、`apps/server`、`packages/shared`）声明 `typescript: ^7.0.2`，lockfile 只解析出一个 7.0.2。TS 7.0 是 Go 重写版，不提供 JS 编译器 API，导致 Storybook 11 无法读取组件 props——Controls / Docs args table 只能退回 babel 版 `react-docgen`，表格覆盖不全。TS 7.1（稳定版 7.1.2，2026-12-17 发布）恢复了模块化编译器 API，Storybook 11 可通过 `docgenSpecifier: '@typescript/native'` 用原生 docgen。为后续引入 Storybook 组件预览，先把 TypeScript 升到 7.1.2。

## 解决方案

三个声明 TS 的包同步把 `typescript` 从 `^7.0.2` 抬到 `^7.1.2`，`pnpm install` 更新 lockfile 并保持单版本；不动 tsconfig、不改业务代码。验收用仓库已有的 `pnpm build` 与 `pnpm test`，不跑 E2E。Storybook 组件预览任务搁置，其已定决策另见 `docs/specs/storybook-component-preview.md`。

## 用户故事

1. 作为维护者，我希望先升 TS 再加 Storybook，以便 Controls 与 Props 表格完整。
2. 作为维护者，我希望三个包同步升，以便 lockfile 保持单版本、不出现混版。
3. 作为维护者，我希望版本号保持 `^` 写法并只抬高下界，以便沿用既有约定。
4. 作为维护者，我希望不动 tsconfig，以便把变更范围限定在依赖本身。
5. 作为维护者，我希望用现有仓库命令验收，以便不引入新的测试 seam。
6. 作为维护者，我希望 Storybook 的已定决策留痕，以便重启任务时不必从头对齐。

## 实现决策

- 变更范围：`apps/admin/package.json`、`apps/server/package.json`、`packages/shared/package.json` 三处 `typescript` 由 `^7.0.2` 改为 `^7.1.2`，以及 `pnpm-lock.yaml`。
- 已核实副作用：`pnpm install` 会在 `pnpm-workspace.yaml` 自动追加 22 条 `minimumReleaseAgeExclude`（TS 7.1.2 于升级前一天发布，pnpm 12 的 supply-chain 默认放行机制）；这是装上新版本所必需，予以保留。
- lockfile 更新后应只解析出一个 TypeScript 版本（7.1.2）；`apps/e2e` 与根包不声明 TS，保持不动。
- tsconfig 全部不动：不引入 `es2026` target/lib，不加 `docgenSpecifier`（那是 Storybook 任务的范围，当前搁置）。
- 版本写法保持 `^`，只抬高下界，不做精确锁定。
- 不改业务源码、领域模型、GLOSSARY 与 ADR。
- 受阻策略：若 7.1 新增的更严格检查（如分布式条件类型、DOM 类型变更）导致编译错误，逐个修复；不因个别错误整体回退到 7.0.2。

## 测试决策

- 好测试的标准：只验证外部可观察行为（能否构建、单测是否通过），不验证版本字符串或内部实现。
- Seam：复用仓库根已有命令——`pnpm build`（含 admin/server/shared 三处 tsc）与 `pnpm test`（server Vitest）；不新增 test double 或新 seam。
- 验收命令：`pnpm install` → `pnpm build` → `pnpm test`。
- 不跑 `pnpm test:e2e`（需起前后端服务、较重）；不跑 `pnpm image:build`。

## 范围外

- 不装 Storybook、不写 story、不改 `components.json` 或视觉规范。
- 不迁移 target/lib 到 es2026，不改任何 tsconfig。
- 不引入 CI/CD、不新增测试框架、不改写既有测试用例。
- 不修复升级前就存在的失败。

## 进一步说明

- 已核实事实：三处声明均为 `^7.0.2`，lockfile 唯一版本 7.0.2；无 CI 配置；构建即 `pnpm -r build` 触发三处 tsc；未发现 7.1 新增严格检查相关代码（`.tsx` 未全量扫描，按高置信度但不穷尽处理）。
- TS 7.1 稳定版 7.1.2 于 2026-12-17 发布，距今一天；升级前未跑基线，若验收失败需先判断是否为升级前既有问题。
- 规格确认后先出子票；收到明确的「开工」指令才开始实现。
