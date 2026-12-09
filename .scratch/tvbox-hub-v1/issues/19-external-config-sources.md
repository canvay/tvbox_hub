# 19: 外部配置源后端（新表 + CRUD + 解析测活 + 导入 upsert）

**What to build:** 新增 `external_configs` 表（外部 TVBox 配置地址收藏夹）及其 CRUD 端点；地址级测活；站点级批量测活端点（不依赖站点 ID、不落库）；站点导入端点增加「已存在可覆盖更新」语义。外部源仅作导入源管理，不参与方案输出。

**Blocked by:** —（仅依赖既有站点导入链路，无未完成前置）

**Status:** ready-for-agent

- [x] `external_configs` 表：`name`（必填、非空、≤50 字）、`url`（必填、http(s)、≤500 字）、`remark`（可选、≤200 字）、`last_check_status` / `last_check_site_count` / `last_checked_at`（系统记录，仅最新一次）、时间戳字段；drizzle 迁移
- [x] CRUD 端点 `GET/POST/PUT/DELETE /api/external-configs`：鉴权保护；名称/URL 校验（复用现有命名与 http url 校验风格）；URL 不要求唯一（同一地址可存多条不同名称的记录）
- [x] 地址级测活端点 `POST /api/external-configs/:id/check`：抓取地址（复用 `fetchConfigText` 的超时与 gh-proxy 镜像回退），尝试解析，成功则把 `last_check_status=ok` + 解析站点数 + 时间写回记录；失败写 `fail`。列表响应直接带这三个字段
- [x] 站点级批量测活端点 `POST /api/site-checks/batch`：请求 `{ checks: [{ type, api }] }`（≤100 条），复用 `health/check.ts` 的 `performCheck` 并行探测，**不写** `sites` / `health_checks` 表，响应 `[{ type, api, ok, latencyMs, reason }]`；鉴权保护
- [x] 导入 upsert 语义：`POST /api/sites/import` 请求条目新增可选标记（如 `overwrite: true`）；对 `api` 命中库内已有站点的条目，标记覆盖更新时更新 `name` / `type`，**不改** `api`，**保留**分组、备注、测活历史；未标记的重复条目维持跳过
- [x] seam 测试：CRUD 校验矩阵、地址测活成功/失败写回、批量测活不落库、导入 upsert（覆盖更新字段范围 + 分组/测活历史保留 + 未标记跳过）

## Comments

- 2026-12-09 与用户对齐的设计决策（grilling 结论）：外部源定位为「导入源收藏夹」，不被方案引用；记录只持久化地址级测活（状态 + 站点数 + 时间），站点级结果只在导入对话框临时展示，不落库；记录不存导入痕迹；批量测活默认全量并发，量大后再考虑限流。
- upsert 字段范围为「更新名称、类型、ext」；分组是用户手动整理的成果，导入不得冲掉。
- 2026-12-09 完成。迁移 `drizzle/0009_external-configs.sql`；记录额外存了 `last_check_reason`（失败原因摘要，票 20 列表展示用）。抓取逻辑从 sites.ts 抽出为 `src/config-fetch.ts` 共用。
- 偏差说明：验收项原文写 upsert 更新「name/type/ext」，但站点池 `sites` 表本身不持久化 ext（ext 仅存在于解析预览），故实际更新 `name`/`type` 两字段；ext 若将来入库可顺手补。
- 测试：新增 `test/external-configs.test.ts` 7 用例（鉴权、CRUD 校验矩阵、测活写回 ok/fail、批量测活不落库、upsert 全语义）；全量 107/107，tsc 通过。
