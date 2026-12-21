# ADR-0015：恢复关键页视觉回归基线

- 状态：Accepted
- 日期：2026-12-21
- 相关：#159、ADR-0009（视觉规范与 CLI 治理）、ADR-0010（背景规范对齐）、ADR-0010-storybook（组件目录）、ADR-0013 / ADR-0014（页面布局）
- 实现：`apps/e2e/tests/visual-baseline.spec.ts`、`apps/e2e/scripts/run-visual.mjs`

## 背景

2026-12-21 样式体检发现：`apps/e2e/tests/visual-baseline.spec.ts` 目前只保留「关键页统一结构」断言，设置页截图基线在 `2ecc7f7` 因视觉改版临时移除；样式改动缺少自动守卫，跨页样式回退只能靠人工发现。样式体检整改（#149–#158）完成后视觉相对定稿，需要评估并恢复视觉回归方案。

候选方案：

- **Playwright 截图基线**：复用现有 `apps/e2e` 的 Chromium、真实双服务、预登录 `storageState` 与临时 SQLite，直接对真实页面做 `toHaveScreenshot` 比对。
- **Storybook 视觉测试**：Storybook 11 已提供组件 story 与明暗 token 预览，但当前仅是本地组件目录（`docs/adr/0010-storybook-component-catalog.md`），没有路由、数据与布局壳，接入自动比对需要额外启动服务和维护第二套基线。
- **两者组合**：覆盖面最全，但会带来两套截图基线、两处更新流程与更高维护成本。

## 决策

1. **方案选型：采用 Playwright 截图基线**。复用现有 E2E 入口与 Chromium，不引入 Storybook 视觉测试或新的测试框架。Storybook 继续作为本地组件目录与人工预览，不替代自动视觉回归。
2. **基线范围**：`apps/e2e/tests/visual-baseline.spec.ts` 固定 7 张截图，聚焦关键页与共享组件状态：
   - 浅色：登录页、概览、影视接口（空态表格）、配置接口（主从布局）、设置页；
   - 深色：概览、设置页。
     覆盖应用壳、六类页面骨架代表、PageHeader / StatCard / ChartCard / DataTableView / StateEmpty / MasterDetailLayout / Field / Card 等共享组件与明暗 token；不做全页面截图。
3. **稳定性措施**：
   - 固定 viewport `1440×900`、`locale=zh-CN`、`timezoneId=Asia/Shanghai`，浅 / 深色通过 `colorScheme` 切换；
   - `page.clock.setFixedTime` 固定页面时钟，`page.route` 为数据接口返回确定夹具（空池、默认方案、固定 `/api/ping` 时间），使基线与分片顺序、残留数据与实时时间无关；认证仍走真实服务；
   - 截图前等待字体加载与 `aria-busy` 消失，使用 `animations: "disabled"`、`caret: "hide"`；
   - 配置接口的输出地址包含随 E2E 分片变化的端口，使用 Playwright `mask` 遮罩该动态链接。
4. **执行入口**：
   - `visual-baseline.spec.ts` 仍位于 `apps/e2e/tests/`，`pnpm test:e2e` 全量运行时会自动执行；
   - 提供聚焦脚本 `pnpm test:visual`（比对）与 `pnpm test:visual:update`（更新）。`apps/e2e/scripts/run-visual.mjs` 为 Playwright 主进程与 worker 注入同一组临时 DB / `storageState` 路径，避免单独运行时各 worker 按 `process.pid` 取到不同路径；
   - 截图存入 `apps/e2e/tests/visual-baseline.spec.ts-snapshots/`，随仓库提交（当前平台后缀为 `-win32.png`）。
5. **基线更新流程**：
   - 修改 UI 后先运行 `pnpm test:visual` 比对；
   - 只有确认是预期的视觉改动，才运行 `pnpm test:visual:update`；
   - 更新后检查 git diff 与截图，确认没有把意外回退写入基线，并与代码改动一并提交；
   - 不允许无脑更新基线来掩盖回归；PR 中说明基线变化原因；
   - 跨平台、字体或浏览器版本变化导致渲染差异时，在同一环境重新生成基线，并在提交说明记录原因。
6. **CI 衔接**：当前 CI 仍只运行 `pnpm check`、`pnpm build`、`pnpm test`，暂不接入 E2E / 视觉基线。原因：截图基线按平台存储（当前为 Windows Chromium `-win32`），GitHub Actions 的 `ubuntu-latest` 字体与渲染存在差异，直接运行会产生假失败；同时 E2E 依赖真实双服务与临时库，尚未进入 CI。后续若将 E2E 接入 CI，需先在固定 Linux 镜像与固定浏览器版本中生成对应平台基线，再在 CI 中运行 `pnpm test:visual`（或按平台维护基线）。

## 理由

- Playwright 已是仓库唯一浏览器测试入口，无需新依赖；真实页面渲染能覆盖应用壳、响应式布局、弹层与明暗主题。
- Storybook 仅本地组件目录，缺少路由、数据与布局壳；引入第二套视觉测试需要额外服务与基线，当前收益低。既有 ADR 已明确 Storybook 不替代 Playwright 视觉基线。
- 固定 API 夹具与固定时钟消除了数据库残留、分片端口与时间文本造成的截图漂移；真实 API 行为继续由既有 E2E 旅程覆盖。
- 明确暂不接入 CI，避免跨平台假失败；把接入前提写清楚，后续迁移到 CI 时不需要重新做方案选型。

## 后果

- 预期视觉改动必须同步更新 7 张基线截图，否则本地 `pnpm test:visual`（以及 `pnpm test:e2e` 中的视觉用例）会失败；无意识的样式回退会被截图 diff 拦下。
- 基线目前只保证 Windows Chromium 环境；Linux / macOS 及其他浏览器需另行重拍，或在接入 CI 时补充对应平台基线。
- 新增关键页面或稳定组件状态时，在 `visual-baseline.spec.ts` 中添加用例并更新基线；动态区域需先固定或遮罩。
