# 01: 项目骨架与测试 seam

**What to build:** 搭起 pnpm workspace 三包结构（服务端、管理后台、共享类型包），服务端跑起 Hono 并暴露一个 ping 端点，管理后台显示它返回的内容；`app.request()` 测试 seam 跑通（内存 SQLite + Vitest）。本票完成后：开发环境一条命令能同时起服务端与后台，测试一条命令全绿——它是后续所有票的地基。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] pnpm workspace 可安装、可构建（`packageManager` 锁版本，`allowBuilds` 放行需要构建的包）
- [x] 服务端有 ping 端点；`app.request()` seam 测试通过（内存 SQLite 独立初始化）
- [x] 管理后台壳（React + Vite + Ant Design 5，中文界面）能调到服务端并展示返回内容
- [x] `packages/shared` 包存在且被两端引用（可先只放占位类型）
- [x] 一条命令同时启动服务端与后台开发模式；一条命令跑全部测试

## Comments

- 2026-12-07 完成。注：本机 pnpm 12.18 实际生效的放行字段是 `allowBuilds`（布尔映射），`onlyBuiltDependencies` 一并保留。
- 验证记录：`pnpm install` / `pnpm build`（shared tsc + server tsc + admin tsc+vite）/ `pnpm test`（4/4 绿）；冒烟：`node apps/server/dist/index.js` 后 `GET :3100/api/ping` 返回 ok，Vite 5173 页面可访问且 `/api` 代理链路返回 ping，`data/tvbox-hub.db` 自动创建（`createDb` 会建父目录）。
