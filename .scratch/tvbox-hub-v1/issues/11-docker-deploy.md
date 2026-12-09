# 11: Docker 部署

**What to build:** docker compose 一键启动完整 v1：单 Docker 镜像（arm64，Apple Silicon Mac mini）托管服务端与后台构建产物，SQLite 落持久化 volume；README 注明自用定位与合规免责。本票完成后：Mac mini 上一条命令部署，重建容器不丢数据。

**Blocked by:** 06, 09, 10, 17

**Status:** ready-for-agent

- [x] 单镜像构建（arm64），托管后台产物与服务端
- [x] docker-compose.yml 一键起，SQLite volume 持久化（spec 故事 30、31）
- [x] 重建容器数据不丢失（compose 验证流程）
- [x] README 中文，含自用免责与合规说明、部署步骤、TVBox 填入指引

## Comments

- 2026-12-09 完成。Dockerfile 多阶段构建：build 阶段装 pnpm@12.18.0 + node-gyp 工具链，`pnpm install --frozen-lockfile` → `pnpm -r build` → `pnpm --filter @tvbox-hub/server deploy --prod /deploy`（产出 dist、drizzle 迁移与生产 node_modules，workspace shared 一并带入）；runtime 用 node:22-bookworm-slim，COPY deploy 到 /app/apps/server、admin dist 到 /app/apps/admin/dist，非 root（node）运行，CMD `node apps/server/dist/index.js`。镜像不写死 --platform：目标机 Mac mini（arm64）上原生构建即为 arm64，x86 机器也可构建同款镜像验证。
- 服务端新增静态托管：createApp 接受 `staticDir`（`@hono/node-server/serve-static`，API 路由优先），index.ts 按 `ADMIN_DIST`（默认 apps/admin/dist、相对仓库根解析）传入，目录不存在则跳过——单镜像下同一 3100 端口同时提供后台页面与 API。
- docker-compose.yml：单服务、端口 3100、`ADMIN_PASSWORD` / `SESSION_SECRET` 缺失时 compose 直接报错；`DB_PATH=/app/data/tvbox-hub.db` 固定写入命名卷 `tvbox-data`；`restart: unless-stopped`、`init: true`、healthcheck 用 node fetch 探 `/api/ping`。
- README.md（中文）：自用定位与合规免责声明、Docker 一键部署、数据卷持久化/备份/升级、x86 交叉构建 arm64、TVBox 填入指引（本地 IP、默认/自定义方案地址、live.txt 自动指向）、本地开发与测试、环境变量表、目录结构与使用提示。
- 验证（Windows Docker Desktop，amd64）：`docker build` 成功；`docker compose -p tvboxhubtest up -d --build` 后容器 healthy，`/` 返回后台 HTML、`/api/ping` 正常；登录 → 建站点 → 加入默认方案 → repo.json 含该站点；`compose down`（保留卷）→ `up -d` 重建容器后站点与 repo.json 输出仍在，卷内 `/app/data` 可见 db/wal/shm；验证后 `down -v` 与镜像已清理。
- 测试：seam 新增静态托管用例（临时目录 index.html + API 优先），全量 100/100；E2E 16/16；admin 生产构建通过。
- 调试记录：Dockerfile 首版带 `# syntax=docker/dockerfile:1`，构建时拉取 dockerfile 前端镜像 TLS 握手失败（EOF）——本文件未用 BuildKit 特有语法，移除该指令后正常；期间 Docker Desktop 引擎退出一次，重启后恢复。
