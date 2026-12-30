# AGENTS.md

本文件面向在本仓库工作的 AI 编码 agent，说明项目结构、常用命令、编码规范与必须遵守的边界。所有文档、注释、提交说明使用中文。

## 项目概览

TVBox Hub 是家庭自用的 TVBox 配置维护中枢：管理员在浏览器维护站点池、直播源、解析器、壁纸与多套配置方案，服务端实时输出 TVBox 可直接加载的配置。

- 技术栈：Node ≥ 22、pnpm 12.30.1 monorepo、TypeScript 7.1、React 19 + Vite + Tailwind CSS v4 + shadcn（radix-nova）、Hono + better-sqlite3 + Drizzle ORM、Vitest、Playwright。
- 目录：
  - `apps/admin`：管理后台，入口 `src/App.tsx`（hash 路由 `#/<page>`），样式入口 `src/styles/index.css` + `src/styles/theme.css`。
  - `apps/server`：HTTP API、配置生成、SQLite 持久化。
  - `apps/e2e`：Playwright 浏览器端到端测试。
  - `packages/shared`：前后端共享类型与纯函数；改动后需先构建供服务端读取 `dist`。
  - `docs/`：`specs/`（规格）、`adr/`（架构决策）、`agents/`（协作约定）。
  - `DESIGN.md`：面向 agent 的视觉规范；`GLOSSARY.md`：领域术语。

## 环境与命令

依赖一律用 **pnpm**（`pnpm run` / `pnpm exec`，不用 `npx`），`package.json` 锁定版本。

```bash
pnpm install                          # 安装依赖（prepare 会安装 husky hook）
pnpm dev                              # 构建 shared，并行启动 server(:3100) 与 admin(:5173)
pnpm build                            # 全工作区构建
pnpm test                             # 服务端 Vitest（内存 SQLite）
pnpm --filter @tvbox-hub/shared build # 修改 shared 后先构建
pnpm check                            # ESLint + Stylelint + Prettier 检查
pnpm lint:fix                         # 自动修复 ESLint
pnpm stylelint:fix                    # 自动修复 Stylelint
pnpm format                           # Prettier 格式化
pnpm test:e2e                         # Playwright E2E（仅在验证既有 spec 覆盖行为时运行）
pnpm --filter @tvbox-hub/e2e e2e:one tests/<journey>.spec.ts
```

`pnpm dev` 中 `5173` 是 Vite 开发服务器并代理 `/api`、`/docs` 到 `3100`；`3100` 是 Hono 服务端，若存在 `apps/admin/dist` 也会托管后台静态资源。

## 工作流程

1. **先读文档**：改动前阅读 `GLOSSARY.md`、相关 `docs/adr/` 与 `docs/specs/`。术语必须与 glossary 一致，不得漂移。
2. **规格优先**：新功能或行为变更先确认/补充 `docs/specs/`（含验收标准与非目标）。发现实现与 ADR 冲突时显式提出，禁止静默覆盖；ADR 只新增不删除，推翻旧决策需写明取代关系。
3. **Issue**：以 GitHub Issues（`canvay/tvbox_hub`）为准，用 `gh` CLI 读写；标题格式 `票 NN：标题`，阻塞关系写 `Blocked by: #N`；标签与流程见 `docs/agents/issue-tracker.md`、`docs/agents/triage-labels.md`。
4. **小步改动**：保持改动聚焦，不顺手重构无关代码，不留下调试残留或临时文件。

## 编码规范

- 文档（spec、ADR、glossary、README、`AGENTS.md`、`DESIGN.md`、代码注释）一律中文。
- 前端：
  - 复用现有组件：优先 `components/ui/`（shadcn CLI 管理，缺组件时用 `pnpm dlx shadcn@latest add <name>`）、`components/common/`、`components/data-table/`，不手写等价 markup。
  - 样式只用语义 token，禁止裸色值与 `dark:` 覆盖；具体规则见 `DESIGN.md`。
  - 表单用 `FieldGroup` + `Field`；空/加载/错误态用 `StateEmpty` / `StateLoading` / `StateError`；危险操作用 `ConfirmDialog`；全局通知用 `notify`。
  - `className` 只负责布局，合并类名用 `cn()`；间距用 `gap-*` 不用 `space-x/y-*`；等宽高用 `size-*`。
- 服务端与共享层：遵守现有分层与 seam 测试结构；数据库变更同步迁移与测试；`packages/shared` 改动需构建后运行服务端测试。
- 依赖：不引入未经说明的依赖；不提交凭据、service-account JSON 或 `.env`。

## 视觉与 UI 规范

实现、修改或评审任何界面之前，必须阅读并遵循根目录 [`DESIGN.md`](DESIGN.md)。它是界面视觉的第一准则，规定了本项目视觉基调、颜色/排版 token、组件用法、页面布局骨架、响应式与可访问性要求以及交付前检查清单；与本文档、`docs/specs/`、`docs/adr/` 冲突时以 `DESIGN.md` 为准。

## 测试与质量门禁

- 提交前由 husky + lint-staged 对暂存文件运行 ESLint / Stylelint / Prettier 并自动修复。
- 完成改动后至少运行 `pnpm check`、`pnpm build`、`pnpm test`。
- **没有对应 spec 的改动不运行 E2E**；E2E 仅用于验证已有规格覆盖的行为。
- Storybook 相关改动遵守 `docs/specs/storybook-component-preview.md` 与 `docs/specs/storybook-stories-separate-dir.md`（ADR-0015）。
- CI 在 push/PR 时运行 `pnpm check`、`pnpm build`、`pnpm test`、`pnpm test:e2e`。

## 安全与边界

- 项目仅面向家庭内网，默认 HTTP 无公网加固；不要默认开启外网访问或弱化认证。
- 不修改与任务无关的配置、锁文件或生成物；不提交构建产物与环境密钥。
