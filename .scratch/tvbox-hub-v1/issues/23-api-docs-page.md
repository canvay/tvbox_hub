# 23: 接口文档页（OpenAPI + Scalar）

**What to build:** 服务端挂载 `/docs`，用 Scalar 渲染一份手写的 OpenAPI 3.1 规范，覆盖全部 60 个端点（含公开的配置输出）。页面可查看、可直接发请求测试；同源自动携带登录 cookie。另加一道防漂移测试：实际注册的 `/api/*` 路由必须全部出现在 spec 里。

**Blocked by:** —

**Status:** done

- [x] 新增依赖 `@scalar/hono-api-reference`（0.12.30，peer `hono ^4.12.5`）；`Scalar.serve()` 挂载到 `/docs`，自带 `/docs/openapi.json`
- [x] 前端资源本地化：`@scalar/api-reference@1.87.1` 的 UMD 单文件（4.5 MB）放入 `apps/admin/public/scalar/standalone.min.js`，同目录 README 标注来源、版本、MIT 许可；`/docs` 配置 `cdn: "/scalar/standalone.min.js"`、`bundle: false`，不依赖外网 CDN
- [x] spec 写在 `apps/server/src/openapi.ts`（TS 模块，随 tsc 进 dist，Docker 零打包风险）：OpenAPI 3.1，`info.title = "TVBox Hub API"`，中文 description 说明鉴权方式
- [x] 覆盖全部端点：7 个公开（ping、auth 三件套、三份配置输出）+ 53 个受保护；按 `tag` 分组（认证、系统、站点、站点分组、直播源、解析器、配置方案、设置项池、配置版本、外部配置源、站点测活、配置输出）
- [x] 每个端点中文 `summary` + `description` + 路径/查询参数说明；有请求体的端点写 `requestBody`（schema + 示例）
- [x] 响应体：列表/详情等读接口给完整 schema；其余只写 200 描述与错误响应 `{ error: string }`
- [x] 鉴权声明：`components.securitySchemes.cookieAuth`（apiKey / cookie / `tvbox_hub_session`），全局 `security`，公开端点 `security: []`
- [x] 防漂移 seam 测试：`app.routes` 中所有 `/api/*` 的「方法 + 路径」（`:id` 规范化为 `{id}`）必须与 `openapiSpec.paths` 双向一致
- [x] 文档页 seam 测试：未登录 `GET /docs` 返回 200 HTML；`GET /docs/openapi.json` 可解析且 `paths` 非空
- [x] Vite dev 代理补 `/docs`（目标同 `VITE_API_TARGET`）；`/scalar` 由 Vite `publicDir` 自动提供
- [x] admin 侧栏新增「接口文档」入口，新标签页打开 `/docs`（不参与页面状态切换）
- [x] E2E：打开 `/docs` 断言 Scalar 渲染出 `TVBox Hub API`；通过 `request` 取 `/docs/openapi.json` 断言合法
- [x] 全量 seam 测试与 E2E 通过；admin 生产构建通过；服务端 `tsc` 构建产出 `dist/openapi.js`

## Comments

- 2026-12-10 与用户对齐（grilling 结论）：路线 C——手写 spec + Scalar 渲染 + 防漂移测试；不做把 60 个路由改造成 zod-openapi 的大改。
- 位置：`/docs` 独立于 admin、公开可看（与静态后台一致），试请求依赖浏览器现有 admin 登录态，未登录时受保护接口返回 401。
- 资源：项目已有网络受限迹象（GitHub raw 走 gh-proxy 回退），故不依赖 jsDelivr，改为仓库自带 `@scalar/api-reference@1.87.1` 的 UMD 单文件（4.5 MB）；不引入 53 MB 的完整 npm 包。
- spec 载体：`src/openapi.ts` 而非 `openapi.json`，避免 `pnpm deploy` 打包 JSON 的风险；仍是版本化、可 diff 的唯一事实源。
- 端点数量：60（7 公开 + 53 受保护）；配置输出三个端点公开且是产品核心，必须文档化。
- 防漂移只保证「路径 + 方法」覆盖，字段级变化仍可能漏，属于可接受范围；后续若想「文档即校验」再考虑迁移 zod-openapi。
- 2026-12-10 完成。`app.ts` 在静态层之前挂载 `app.route("/docs", Scalar.serve(...))`；`/docs` 不在 `/api/*` 下，天然不受登录中间件拦截。移除了 `withCredentials`——当前版本的类型不接受该选项，同源 `fetch` 默认即携带 cookie。
- 资源加载：`cdn` 指向 `/scalar/standalone.min.js` 时 Scalar 走 UMD 单文件（`bundle: false`），HTML 内无外网请求；生产由静态层从 `admin/dist/scalar/` 提供，dev/E2E 由 Vite `publicDir` 提供。
- 测试结果：seam 115/115（新增 openapi.test.ts 5 例）；E2E 17/17（新增 api-docs.spec.ts）；admin 生产构建通过；服务端 `tsc` 构建通过（`dist/openapi.js` 116 KB）。
