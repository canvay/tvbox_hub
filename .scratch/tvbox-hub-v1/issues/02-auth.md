# 02: 登录鉴权

**What to build:** 管理员用用户名密码登录管理后台；除配置端点外，所有后台 API 受 session 保护，未登录访问被拒，后台 UI 跳登录页。本票完成后：不登录看不到任何管理功能。

**Blocked by:** 01

**Status:** ready-for-agent

- [x] 用户名密码登录，签发 session cookie；登出可用
- [x] 会话过期后需重新登录（spec 故事 29）
- [x] 后台 API 中间件统一校验会话，未登录返回未授权
- [x] 配置端点（后续票添加）路径被排除在鉴权之外
- [x] 登录/登出流程有 seam 测试覆盖（含错误密码）
- [x] 账号凭据来自配置（环境变量），不硬编码

## Comments

- 2026-12-07 完成。实现：JWT（HS256）签名 session cookie（`hono/jwt`，过期时间在 payload 内）、`timingSafeEqual` 常数时间比较凭据、公开前缀白名单（`/api/ping`、`/api/auth/`、`/api/config/`）、凭据只从环境变量（`.env.example` 提供 `ADMIN_USERNAME/ADMIN_PASSWORD/SESSION_SECRET/SESSION_TTL_HOURS`）。未配置凭据时登录返回 503 并在启动日志告警。
- 设计取舍：登出只删浏览器 cookie，无服务端会话表——已过期的合法签名 token 在有效期内仍可通过校验；单人内网场景下接受该取舍，已在测试注释中记录。
- 验证：17/17 测试绿（含过期/伪造签名/503/公开路径 404 而非 401）；真实服务冒烟 curl 走通 登录→me→守卫 401→带 cookie 放行 404→登出。
