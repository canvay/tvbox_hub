# TVBox Hub

家庭自用的 TVBox 配置维护中枢。

## 文档语言

- 本项目所有文档（spec、issue、ADR、glossary、README、代码注释）一律使用中文。

## Agent skills

### Issue tracker

Issues 以 GitHub Issues 为准（`canvay/tvbox_hub`），用 `gh` CLI 读写。v1 规格见 `docs/specs/v1.md`。见 `docs/agents/issue-tracker.md`。

### Triage labels

分诊标签沿用五个标准状态角色，标签名与角色名一致。见 `docs/agents/triage-labels.md`。

### Domain docs

Single-context 布局：根目录 `GLOSSARY.md` + `docs/adr/`。见 `docs/agents/domain.md`。

## UI 实现约束

- 实现 UI 时，**尽量复用现有组件，并使用 shadcn UI 组件库**；优先从 `components/ui/`、`components/common/` 中选取，没有对应组件时再用 `pnpm dlx shadcn@latest add <name>` 补齐，不手写等价 markup。

## 工具链约定

- 依赖一律用 **pnpm** 管理（`pnpm run` / `pnpm exec`，不用 npx），`package.json` 中 `packageManager` 锁版本

## 质量检查

- 提交前会由 husky + lint-staged 自动对暂存文件运行 ESLint / Stylelint / Prettier（并自动修复）。
- 完整检查：`pnpm check`（ESLint + Stylelint + Prettier 格式检查）。
- 自动修复全仓库：`pnpm lint:fix`、`pnpm stylelint:fix`、`pnpm format`。
