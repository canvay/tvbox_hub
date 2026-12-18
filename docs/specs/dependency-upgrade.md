# 规格：依赖全量升级（含 major）

## 问题陈述

项目 26 项依赖落后于 latest，其中 13 项跨 major（React 19、Hono 5、TypeScript 7、Vite 8、Vitest 5、better-sqlite3 13 等）。长期停留在旧版本会累积兼容与安全风险，也阻碍后续采用新能力。维护者希望把依赖一次性刷到 latest，同时保证交付形态（单仓构建、单测、E2E、Docker 镜像）始终可用、失败可逐段回滚。

## 解决方案

从 `main` 切出 `deps-upgrade` 分支：先在升级前跑一遍完整验收建立绿色基线，再按 6 个批次把全部 26 项依赖升到 latest，每批一个提交并单独验收；全部验证通过后合并。某批若在验收标准下无法全绿，就摘出该批并记为 issue，其余批次照常推进。Node 运行时保持 22；pnpm 升到 12.30.1，并在仓库声明、锁文件与 Dockerfile 三处保持一致。

## 用户故事

1. 作为维护者，我希望在动依赖前先跑一遍完整验收，以便确认起始状态是绿的、后续失败可归因。
2. 作为维护者，我希望升级在独立分支上进行，以便主分支随时可用、不满意可整体丢弃。
3. 作为维护者，我希望每个批次一个提交，以便用 `git revert` 逐段回退而不影响其他批次。
4. 作为维护者，我希望 patch/minor 与 pnpm 版本先升完，以便后续 major 迁移建立在一个干净基线上。
5. 作为维护者，我希望 drizzle-orm 升到 0.45 时保持 drizzle-kit 与现有迁移产物可用，以便数据库迁移不中断。
6. 作为维护者，我希望 React 与 @types/react、@types/react-dom 同批升到 19，以便类型与运行时保持一致。
7. 作为维护者，我希望 Radix、lucide-react、sonner 等 React 生态依赖的 peer 支持 React 19，以便 UI 不出现兼容性断点。
8. 作为维护者，我希望 Hono 5 与 @hono/node-server 2 同批升级，以便服务端框架与适配器匹配。
9. 作为维护者，我希望 Scalar API 参考组件在 Hono 5 下仍可用，以便 API 文档页不退化。
10. 作为维护者，我希望 Vite 8、@vitejs/plugin-react 6 与 Vitest 5 同批升级，以便构建工具链的 peer 约束被一次性满足。
11. 作为维护者，我希望升级后 E2E 仍能启动前后端并跑通既有旅程，以便交付路径不被破坏。
12. 作为维护者，我希望 TypeScript 单独成批升级到 7，以便编译错误能集中定位、不被其他批次掩盖。
13. 作为维护者，我希望 TypeScript 升级后三个 tsconfig 覆盖的包都能编译通过，以便单仓各处类型一致。
14. 作为维护者，我希望 better-sqlite3 13 与 @types/better-sqlite3 9 同批升级，以便原生模块与类型声明匹配。
15. 作为维护者，我希望 @types/node 升到 26，以便类型声明与生态 latest 保持一致；即使运行时仍是 Node 22。
16. 作为维护者，我希望 pnpm 版本在 package.json、锁文件与 Dockerfile 三处一致，以便本地与镜像构建不会因版本漂移失败。
17. 作为维护者，我希望保持 Node 22 运行时与 Docker 基础镜像不变，以便把变量限制在依赖本身。
18. 作为维护者，我希望版本号保持 `^` 写法并只抬高下界，以便沿用现有约定、不引入新策略。
19. 作为维护者，我希望 packageManager 与 alpha 版依赖维持精确版本，以便工具链与预发布依赖不被意外漂移。
20. 作为维护者，我希望每批都跑 build、单测与 E2E，以便每批提交本身是可验证的。
21. 作为维护者，我希望镜像构建只在安全批与最终合并前各跑一次，以便避免交叉构建 arm64 镜像带来的高成本。
22. 作为维护者，我希望某一 major 受阻时单批摘出并记 issue，以便单一依赖不会卡死整轮升级。
23. 作为维护者，我希望所有批次完成后跑一次完整验收（含镜像构建），以便确认交付形态整体可用。
24. 作为维护者，我希望升级过程中不改动业务代码行为与领域术语，以便这份变更的评审范围足够窄。
25. 作为维护者，我希望最终合并前能清楚看到每批复盘与遗留 issue，以便决定是否需要后续跟进。

## 实现决策

- 变更范围仅限依赖声明与工具链配置：根 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`，以及 server / admin / e2e / shared 四个包的依赖声明，和 `Dockerfile`。不改业务源码与领域模型；`GLOSSARY.md` 与 `docs/adr/` 不动。
- 批次顺序（每批一个提交，前一批验收通过后开始）：① 全部 patch/minor + drizzle-orm 0.45 + pnpm 12.30.1；② React 19 + @types/react 19 + @types/react-dom 19；③ Hono 5 + @hono/node-server 2；④ Vite 8 + @vitejs/plugin-react 6 + Vitest 5；⑤ TypeScript 7；⑥ better-sqlite3 13 + @types/better-sqlite3 9 + @types/node 26。
- 耦合约束：plugin-react 6 要求 vite 8；Vite 8 / Vitest 5 / plugin-react 6 / Hono 5 要求 Node ≥22.12（Docker 的 `node:22` 满足）；React 与对应 types 必须同批。
- 版本写法：除 `packageManager`（精确 12.30.1）与 `@uiw/react-json-view`（保持精确 alpha 46）外，其余保持 `^` 并抬高下界到升级后的版本。
- 工具链：Node 运行时与 Docker 基础镜像保持 22，`engines.node` 保持 `>=22`；pnpm 三处同步到 12.30.1。
- `@types/node` 升到 26，与运行时 Node 22 的差异按"类型声明属 devDependency"处理；若用到运行时缺失的 API，按受阻策略单独摘出。
- 受阻策略：某批未达验收标准时，从分支中摘出该批、按项目约定记为 issue（`canvay/tvbox_hub`，标签按 triage 约定），其余批次继续；最终合并只包含通过验收的批次。
- 不新增测试框架或 CI；不引入新的测试 seam，复用现有仓库级命令作为验收入口。

## 测试决策

- 好测试的标准：只验证外部可观察行为（能否构建、测试是否通过、E2E 旅程是否跑通、镜像是否产出），不验证依赖版本字符串或内部实现细节。
- Seam：使用仓库根已有的四个入口作为最高层 seam——`pnpm build`、`pnpm test`、`pnpm test:e2e`、`pnpm image:build`；不新增 test double 或新 seam。此决定已由验收标准与每批验收深度两轮确认。
- 先跑基线：升级前在 main 上完整跑一遍四个入口，记录结果。
- 每批验收：build + test + test:e2e；`image:build` 只在安全批与最终合并前各跑一次。
- 测试先例：server 单测位于 `apps/server/test/`（Vitest），E2E 位于 `apps/e2e/tests/`（Playwright）并使用临时数据库，镜像构建由 `scripts/package-image.mjs` 封装。

## 范围外

- 不改业务代码行为、领域模型、术语表与 ADR。
- 不把 Node 运行时或 Docker 基础镜像升到 24/26。
- 不新增 CI/CD 配置、不引入新测试框架、不改写既有测试用例。
- 不迁移 shadcn CLI 组件或改视觉规范。
- 不修复升级前就存在的失败（基线阶段若发现，单独记 issue）。
- 不发布镜像、不部署、不改动线上数据。

## 进一步说明

- 已核实事实：相关 peer 均支持 React 19 与 Hono 5；`@uiw/react-json-view@2.0.0-alpha.46` 已是 latest tag；drizzle-kit 0.31 为最新；E2E 使用临时库，无真实数据风险；仓库没有 CI 配置。
- 规格确认后先出子票；收到明确的「开工」指令才开始实现。
