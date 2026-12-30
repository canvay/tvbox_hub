# TVBox Hub

家庭自用的 TVBox 配置维护中枢：在浏览器里维护影视源站点、直播源、解析器与多套配置方案，服务端实时生成 TVBox 可直接加载的配置地址。

> **自用与合规声明**
>
> 本项目是个人家庭内网自用的配置管理工具，不提供、不内置、不分发任何影视资源、源站或播放内容。所有站点地址、直播地址、解析接口均由使用者自行录入和维护。
>
> 使用本项目时，请自行确认所访问的内容来源合法，并遵守所在地法律法规与版权要求。作者不对使用者的数据、配置及使用行为承担任何责任，也不提供任何形式的服务承诺。

## 功能

- **站点池**：影视源站点增删改查、文本标签（可多个）、type=3 爬虫源按引擎分类（JS / Python / Java JAR / HTTP，按 api 自动识别）、手动检测（可用 / 失效）、从 TVBox 配置地址导入；站点、站点接口、频道、频道组均支持「上架 / 下架」状态筛选与批量操作
- **直播源**：频道分组与频道维护（多地址容错）、TXT 导入导出、生成 `live.txt`
- **解析器池**：解析器名称 / 类型 / 地址维护
- **多配置方案**：默认方案固定地址；自定义方案（如“儿童模式”）各自输出独立配置地址，可分别勾选站点、直播频道、解析器
- **设置项搭配**：flags 多选、壁纸单选、spider jar 单选，三个池统一维护
- **配置版本**：保存默认方案快照、一键回滚；最多保留最近 10 个版本
- **单管理员登录**：用户名密码 + session cookie，仅保护后台与后台 API；TVBox 配置输出地址公开可读
- **接口文档**：`/docs` 用 Scalar 展示全部 API 并可直接发请求测试；前端资源随镜像自带，离线可用

## Docker 部署（推荐）

前置：Docker 与 Docker Compose。目标设备是 Apple Silicon Mac mini 时，直接在机器上构建即得到 arm64 镜像。

```bash
cp .env.example .env
# 编辑 .env，至少填好：
#   ADMIN_PASSWORD=你的强密码
#   SESSION_SECRET=$(openssl rand -hex 32)
docker compose up -d --build
```

启动后打开 `http://<Mac mini 局域网 IP>:3100` 登录后台。容器带健康检查，`docker compose ps` 显示 `healthy` 即就绪。

### 登录与账号密码

- 首次启动：若 `.env` 配了 `ADMIN_USERNAME` / `ADMIN_PASSWORD`，用它们播种一次；两者都没配则用默认账号 `admin` / 密码 `admin123`，登录页会提示修改。
- 账号密码的真相源在数据库，之后由后台侧栏「设置」页维护；改密需填当前密码，成功后所有已登录会话立即失效，须用新账密重新登录。环境变量此后不再覆盖数据库。
- 忘记密码：在 `.env` 设置 `RESET_ADMIN=1` 并填好 `ADMIN_USERNAME` / `ADMIN_PASSWORD`，重启服务即强制把账号密码重置为 env 的值（同时踢掉旧会话）。重置后建议把 `RESET_ADMIN` 改回空并重启，避免下次重启再次覆盖。

### 数据持久化与备份

SQLite 数据库写在命名卷 `tvbox-data` 的 `/app/data/tvbox-hub.db`：

- `docker compose down` 只删除容器，**数据保留**
- `docker compose up -d` 重建容器后数据仍在
- `docker compose down -v` 会连同数据卷一起删除，**谨慎使用**

备份（先停服务，保证 WAL 落盘）：

```bash
docker compose stop
docker compose cp tvbox-hub:/app/data ./data-backup
docker compose start
```

升级：`git pull && docker compose up -d --build`，命名卷不受影响。

### 没有 Apple Silicon 机器时

也可以在 x86 机器上交叉构建 arm64 镜像后导入 Mac mini：

```bash
docker buildx build --platform linux/arm64 -t tvbox-hub:latest --load .
docker save tvbox-hub:latest | gzip > tvbox-hub-arm64.tar.gz
# 在 Mac mini 上：
gunzip -c tvbox-hub-arm64.tar.gz | docker load
docker compose up -d
```

### 构建并打包镜像

`scripts/package-image.mjs` 把「构建镜像 → 打包成 tar.gz」串成一条命令，产物供后续传到目标设备导入。脚本不连接路由器，也不重建容器。

```bash
# 默认 arm64，产物 tvbox-hub-arm64.tar.gz（已 gitignore）
pnpm image:build

# 目标设备是 armv7l
TARGET_ARCH=armv7 pnpm image:build
```

可选环境变量：`TARGET_ARCH`（arm64 / armv7 / amd64）、`IMAGE`（默认 `tvbox-hub:latest`）。

## TVBox 填入指引

1. 后台「配置方案」页选择方案，复制其输出地址：
   - 默认方案：`http://<Mac mini 局域网 IP>:3100/api/config/repo.json`
   - 自定义方案：`http://<Mac mini 局域网 IP>:3100/api/config/p/<slug>.json`
2. 打开 TVBox → 设置 → 配置地址，粘贴上述地址并确定，回首页等待配置加载。
3. 直播地址由配置内的 `lives` 自动指向 `http://<IP>:3100/api/config/live.txt`，无需单独填写。

注意：电视端必须使用 Mac mini 的**局域网 IP**，不能用 `localhost`。不同电视可分别使用不同的自定义方案地址。

## 本地开发

```bash
pnpm install
cp .env.example .env   # 可选配置 ADMIN_USERNAME / ADMIN_PASSWORD；不配则用默认 admin/admin123
pnpm dev               # 服务端 :3100 + 后台 :5173（Vite 代理 /api）
```

**为什么 `5173` 和 `3100` 都能打开后台？**

- `5173` 是 Vite 开发服务器：提供源码与热更新，把 `/api`、`/docs` 代理到 `3100`（目标可由 `VITE_API_TARGET` 覆盖）。
- `3100` 是 Hono 服务端（`PORT` 默认 `3100`）：它把 `ADMIN_DIST`（默认 `apps/admin/dist`）作为静态目录挂到 `/*`。本地已构建过该目录（`pnpm build` / 镜像构建都会生成），`app.ts` 的 `existsSync` 判断成立，因此 3100 也一并提供后台页面。
- 两者并存是本地存在构建产物的结果，并非设计上的双入口：删掉 `apps/admin/dist` 后 3100 只剩 API，后台只能走 5173。生产单镜像只暴露 3100，后台由服务端托管，与 Vite 无关。

改动 `packages/shared` 后需要先构建，服务端测试读取其 `dist` 产物：

```bash
pnpm --filter @tvbox-hub/shared build
```

## 测试

```bash
pnpm test        # 服务端 seam 测试（Vitest，内存 SQLite）
pnpm test:e2e    # 浏览器端到端（Playwright，真实双服务 + 临时数据库）
# 单条旅程（自动使用独立端口、临时库与会话）
pnpm --filter @tvbox-hub/e2e e2e:one tests/health-journey.spec.ts
```

## 代码检查

```bash
pnpm check        # ESLint + Stylelint + Prettier 格式检查（完整）
pnpm lint:fix     # 自动修复 ESLint 问题
pnpm stylelint:fix
pnpm format       # 全仓库 Prettier 格式化
```

提交前由 husky + lint-staged 自动对暂存文件运行 ESLint / Stylelint / Prettier；首次克隆后执行 `pnpm install` 会通过 `prepare` 脚本安装 hook。PR 由 GitHub Actions 运行 `pnpm check`、`pnpm build`、`pnpm test`、`pnpm test:e2e`。

## 环境变量

| 变量                | 必填     | 默认                | 说明                                                                                |
| ------------------- | -------- | ------------------- | ----------------------------------------------------------------------------------- |
| `ADMIN_USERNAME`    | 否       | `admin`             | 管理员用户名，仅首次播种/重置时使用                                                 |
| `ADMIN_PASSWORD`    | 否       | `admin123`          | 管理员密码，仅首次播种/重置时使用；平时由后台「设置」页维护                         |
| `RESET_ADMIN`       | 否       | 空                  | 设为 `1` 且账密齐全时，启动时强制重置库中账号密码                                   |
| `SESSION_SECRET`    | 建议必填 | 每次启动随机        | 会话签名密钥；不配置则重启后会话全部失效                                            |
| `SESSION_TTL_HOURS` | 否       | `168`               | 会话有效期（小时）                                                                  |
| `PORT`              | 否       | `3100`              | 服务端监听端口                                                                      |
| `DB_PATH`           | 否       | `data/tvbox-hub.db` | SQLite 路径；相对路径按仓库根解析，容器内由 compose 固定为 `/app/data/tvbox-hub.db` |
| `ADMIN_DIST`        | 否       | `apps/admin/dist`   | 后台静态产物目录；该目录存在时即由服务端托管（单镜像部署必须）                      |

## 目录结构

```
DESIGN.md       项目视觉准则（色彩、排版、组件样式、布局与页面生成说明）
apps/server     Hono + better-sqlite3 + Drizzle ORM，HTTP API 与配置输出
apps/admin      React + Vite + Tailwind/shadcn 管理后台
apps/e2e        Playwright 浏览器旅程
packages/shared 前后端共享的类型与纯函数（配置生成、TXT 解析等）
```

## 使用提示

- 仅面向家庭内网。默认走 HTTP，没有公网加固；如需外网访问，请自行在前面加反向代理与 HTTPS。
- 站点检测只由管理员在后台手动触发（单条、批量），服务端启动后与运行期间都不会定时自动检测，也不再提供检测间隔配置。
- 配置输出是实时的：后台调整成员关系或设置项后，TVBox 重新加载配置即可生效，无需重新生成版本。
- 「配置版本」保存的是默认方案成员站点集合的快照，用于误操作后的整体回滚；回滚前会自动保存当前状态，可再回滚撤销。
