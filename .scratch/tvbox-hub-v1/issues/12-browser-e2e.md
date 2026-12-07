# 12: 浏览器自动化测试（Playwright E2E）

**What to build:** 用 Playwright 建立管理后台的浏览器端到端测试：独立 `apps/e2e` 包，`webServer` 自动拉起真实双服务（vite dev + Hono 服务端，固定测试端口），服务端使用临时 SQLite 文件与测试夹具凭据；v1 四条关键旅程用例全绿。本票完成后：登录流程从浏览器点击到数据库全链路有自动化保障，且后续每张票可以顺手补一条旅程用例。

**Blocked by:** 02

**Status:** ready-for-agent

- [x] `apps/e2e` 包（`@tvbox-hub/e2e`）就位：Playwright + `@playwright/test`，仅 Chromium，依赖安装含浏览器二进制
- [x] `webServer` 拉起真实双服务：测试用固定端口（与开发端口 3100/5173 错开）、临时 SQLite 文件（`os.tmpdir()` 随机名，测试结束清理）、测试夹具凭据直接写在测试代码中
- [x] 四条 v1 用例通过：登录成功（进入概览看到服务端状态正常）、登录失败（错误密码提示、留在登录页）、退出登录（回登录页且刷新后仍如此）、未登录守卫（直访受保护页落到登录页）
- [x] 根脚本 `pnpm test:e2e` 一键触发；`pnpm test` 快速回路不受影响
- [x] 无头模式默认运行；报告（Playwright HTML report）可查看失败 trace

## Comments

- 2026-12-07 完成。E2E 4/4 绿（约 8s），`pnpm test` 快速回路 17/17 不受影响，临时库零残留。
- 调试记录：① `pnpm run dev -- --port 5199` 的 `--` 会被原样透传导致 vite 起不来——为 admin/server 增加专用 `dev:e2e` 脚本；② AntD 两字按钮自动插空格（「登 录」），定位器改用 `/登\s*录/`；③ webServer 超时等异常中断会跳过 teardown 留下临时库——teardown 改为按 `tvbox-hub-e2e-*` 前缀清扫全部残留。
- vite 代理目标改为 `VITE_API_TARGET` 可注入（缺省仍是开发端口 3100）。
