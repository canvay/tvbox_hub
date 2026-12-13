import { Hono } from "hono";
import { SITE_TYPES, type BatchSiteCheckResultItem, type SiteType } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { performCheck } from "../health/check.js";

const MAX_BATCH = 100;
const API_MAX = 500;

/**
 * 站点级批量测活（票 19）：按 {type, api} 探测，不依赖站点 id，
 * 解析出的站点在导入前即可测活。纯探测：不写 sites / health_checks 表。
 * fetchFn 可注入（测试用 stub 替代真实上游）。
 */
export function registerSiteCheckRoutes(
  app: Hono,
  _db: AppDatabase,
  { fetchFn = fetch }: { fetchFn?: typeof fetch } = {},
) {
  const router = new Hono();

  router.post("/batch", async (c) => {
    const body = await c.req.json<{ checks?: unknown }>().catch(() => null);
    if (!body || !Array.isArray(body.checks)) {
      return c.json({ error: "请提供 checks 数组" }, 400);
    }
    if (body.checks.length === 0) {
      return c.json({ error: "checks 不能为空" }, 400);
    }
    if (body.checks.length > MAX_BATCH) {
      return c.json({ error: `单次最多 ${MAX_BATCH} 条` }, 400);
    }

    const checks: Array<{
      type: SiteType;
      api: string;
      spiderType?: string | null;
      host?: string | null;
    }> = [];
    for (const raw of body.checks as Array<Record<string, unknown>>) {
      const type = raw.type as SiteType;
      const api = typeof raw.api === "string" ? raw.api.trim() : "";
      if (!SITE_TYPES.includes(type)) {
        return c.json({ error: `站点类型必须是 ${SITE_TYPES.join("/")} 之一` }, 400);
      }
      if (!api || api.length > API_MAX) {
        return c.json({ error: "接口地址不能为空且不能超过 500 字" }, 400);
      }
      const spiderType = raw.spiderType ?? undefined;
      const host = raw.host ?? undefined;
      if (
        (spiderType !== undefined && typeof spiderType !== "string" && spiderType !== null) ||
        (host !== undefined && typeof host !== "string" && host !== null)
      ) {
        return c.json({ error: "spiderType / host 必须是字符串或 null" }, 400);
      }
      checks.push({
        type,
        api,
        ...(spiderType !== undefined ? { spiderType: spiderType as string | null } : {}),
        ...(host !== undefined ? { host: host as string | null } : {}),
      });
    }

    // 全量并行（与 check-all 一致）；结果顺序与请求一致，便于前端对位回填
    const results: BatchSiteCheckResultItem[] = await Promise.all(
      checks.map(async ({ type, api, spiderType, host }) => {
        const result = await performCheck(type, api, fetchFn, { spiderType, host });
        return {
          type,
          api,
          ok: result.ok,
          latencyMs: result.latencyMs,
          reason: result.reason ?? null,
          host: result.host ?? null,
        };
      }),
    );
    return c.json({ results });
  });

  app.route("/api/site-checks", router);
}
