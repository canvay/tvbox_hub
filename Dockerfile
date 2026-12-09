# 单镜像：构建 shared + server + admin，运行期只带服务端生产依赖与后台静态产物。
# 目标平台为 arm64（Apple Silicon Mac mini）；在目标机上原生构建即可，
# 这里不写死 --platform，x86 开发机也能构建同一份镜像用于验证。

FROM node:22-bookworm-slim AS build
WORKDIR /app

# 与仓库 packageManager 保持一致的 pnpm 版本
RUN npm install -g pnpm@12.18.0

# better-sqlite3 在缺少预编译包时需要 node-gyp 工具链
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

# 先复制清单与锁文件，最大化利用 Docker 层缓存
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/admin/package.json apps/admin/
COPY apps/e2e/package.json apps/e2e/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm -r build

# 生成只含服务端生产依赖的独立目录（含 dist、drizzle 迁移与 workspace shared 包）
RUN pnpm --filter @tvbox-hub/server deploy --prod /deploy

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV PORT=3100
WORKDIR /app

# deploy 目录即 apps/server 的运行形态（dist/drizzle/node_modules 齐备）
COPY --from=build /deploy ./apps/server
# 后台构建产物由服务端托管（server 默认解析 apps/admin/dist）
COPY --from=build /app/apps/admin/dist ./apps/admin/dist

# 非 root 运行；SQLite 数据目录通过 volume 挂载
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

EXPOSE 3100
CMD ["node", "apps/server/dist/index.js"]
