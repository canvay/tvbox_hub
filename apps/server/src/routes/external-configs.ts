import { Hono } from "hono";
import { asc, eq, inArray } from "drizzle-orm";
import type { ExternalCheckStatus, ExternalConfigCheckResult } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { externalConfigs, type ExternalConfigRow } from "../db/schema.js";
import { fetchConfigText } from "../config-fetch.js";
import { annotateParsedWithExisting } from "../import-dedup.js";
import { parseTvboxConfig } from "@tvbox-hub/shared";

const NAME_MAX = 50;
const URL_MAX = 500;
const REMARK_MAX = 200;
const BATCH_MAX = 100;

/** 批量端点入参：正整数 id 数组，去重、单次上限 BATCH_MAX */
function parseBatchIds(body: unknown): number[] | null {
  const raw = (body as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(raw) || raw.length > BATCH_MAX) return null;
  const ids = raw.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return [...new Set(ids)];
}

/** 地址级检测并写回记录；单条检测与批量检测共用，保证行为一致 */
async function checkAndPersist(
  db: AppDatabase["db"],
  record: ExternalConfigRow,
  fetchFn: typeof fetch,
): Promise<ExternalConfigCheckResult> {
  // 响应耗时 = 从发起抓取到解析完成的毫秒数（失败路径同样计时）
  const startedAt = Date.now();
  let ok: boolean;
  let siteCount: number | null = null;
  let reason: string | null = null;
  let via: string | undefined;
  try {
    const fetched = await fetchConfigText(record.url, fetchFn);
    // baseUrl 供 spider 相对路径补全（相对配置源地址，与 TVBox 客户端一致）
    const parsed = parseTvboxConfig(fetched.text, { baseUrl: record.url });
    ok = true;
    siteCount = parsed.sites.length;
    via = fetched.via;
  } catch (err) {
    // 抓取失败（网络/HTTP）与解析失败（结构不合法）都算地址级检测失败
    ok = false;
    reason = String((err as Error).message ?? err).slice(0, 200);
  }
  const latencyMs = Date.now() - startedAt;

  const now = new Date();
  await db
    .update(externalConfigs)
    .set({
      lastCheckStatus: ok ? "ok" : "fail",
      lastCheckSiteCount: siteCount,
      lastCheckReason: reason,
      lastCheckedAt: now,
      lastCheckLatencyMs: latencyMs,
      updatedAt: now,
    })
    .where(eq(externalConfigs.id, record.id));

  return { ok, siteCount, reason, latencyMs, ...(via ? { via } : {}) };
}

/** 行 → API 传输形态（时间转 ISO 字符串） */
function toDto(row: ExternalConfigRow) {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    remark: row.remark,
    lastCheckStatus: row.lastCheckStatus as ExternalCheckStatus,
    lastCheckSiteCount: row.lastCheckSiteCount,
    lastCheckReason: row.lastCheckReason,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    lastCheckLatencyMs: row.lastCheckLatencyMs,
    // 列表不返回 JSON 原文（可能很大），仅给是否已有快照的标记，原文用 /raw 读取
    hasConfigJson: row.lastConfigJson !== null,
    lastConfigJson: null,
    lastFetchVia: row.lastFetchVia,
    lastFetchedAt: row.lastFetchedAt ? row.lastFetchedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface ExternalConfigInput {
  name: string;
  url: string;
  remark?: string;
  /** 解析页已抓到的原文：新增时直接复用为快照，不再请求网络（仅新增接受） */
  text?: string;
}

function validateInput(
  body: unknown,
  { partial = false }: { partial?: boolean } = {},
): { ok: true; value: Partial<ExternalConfigInput> } | { ok: false; error: string } {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return { ok: false, error: "请求体必须是 JSON 对象" };

  const value: Partial<ExternalConfigInput> = {};

  if (b.name !== undefined || !partial) {
    if (typeof b.name !== "string" || !b.name.trim()) {
      return { ok: false, error: "名称不能为空" };
    }
    if (b.name.trim().length > NAME_MAX) {
      return { ok: false, error: `名称不能超过 ${NAME_MAX} 字` };
    }
    value.name = b.name.trim();
  }

  if (b.url !== undefined || !partial) {
    if (typeof b.url !== "string" || !/^https?:\/\/.+/i.test(b.url.trim())) {
      return { ok: false, error: "配置地址必须是 http(s):// 开头的合法 URL" };
    }
    if (b.url.trim().length > URL_MAX) {
      return { ok: false, error: `配置地址不能超过 ${URL_MAX} 字` };
    }
    value.url = b.url.trim();
  }

  if (b.remark !== undefined) {
    if (b.remark !== null && typeof b.remark !== "string") {
      return { ok: false, error: "备注必须是字符串" };
    }
    if (b.remark && b.remark.length > REMARK_MAX) {
      return { ok: false, error: `备注不能超过 ${REMARK_MAX} 字` };
    }
    value.remark = b.remark?.trim() || undefined;
  }

  if (!partial && b.text !== undefined) {
    if (typeof b.text !== "string") {
      return { ok: false, error: "配置原文必须是字符串" };
    }
    value.text = b.text;
  }

  return { ok: true, value };
}

/**
 * 外部配置源路由（票 19）：保存的 TVBox 配置地址收藏夹，仅作导入源管理。
 * 地址不要求唯一（同一地址可存不同名称的多条记录）；无引用关系，可直接删。
 * fetchFn 可注入（测试用 stub 替代真实上游）。
 */
export function registerExternalConfigRoutes(
  app: Hono,
  { db }: AppDatabase,
  { fetchFn = fetch }: { fetchFn?: typeof fetch } = {},
) {
  const router = new Hono();

  router.get("/", async (c) => {
    const rows = await db.select().from(externalConfigs).orderBy(asc(externalConfigs.id));
    return c.json({ items: rows.map(toDto) });
  });

  // 批量端点须注册在 /:id/* 之前，避免被动态参数路由抢先匹配
  router.post("/batch/delete", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    if (!ids.length) return c.json({ deleted: 0, missing: 0 });
    const rows = await db
      .delete(externalConfigs)
      .where(inArray(externalConfigs.id, ids))
      .returning({ id: externalConfigs.id });
    return c.json({ deleted: rows.length, missing: ids.length - rows.length });
  });

  router.post("/batch/check", async (c) => {
    const ids = parseBatchIds(await c.req.json().catch(() => null));
    if (!ids) return c.json({ error: `ids 必须是正整数数组，单次最多 ${BATCH_MAX} 条` }, 400);
    if (!ids.length) return c.json({ checked: 0, missing: 0, results: [] });
    const rows = await db.select().from(externalConfigs).where(inArray(externalConfigs.id, ids));
    const results = await Promise.all(rows.map((row) => checkAndPersist(db, row, fetchFn)));
    return c.json({
      checked: results.length,
      missing: ids.length - rows.length,
      results,
    });
  });

  router.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const v = validateInput(body);
    if (!v.ok) return c.json({ error: v.error }, 400);

    // 新增即抓取配置原文并落库：解析页已抓到的内容用 text 复用，避免重复请求
    let snapshot: { text: string; via: string } | null = null;
    if (v.value.text !== undefined) {
      snapshot = { text: v.value.text, via: "解析页复用" };
    } else {
      try {
        snapshot = await fetchConfigText(v.value.url!, fetchFn);
      } catch {
        // 抓取失败不阻塞新增：记录照常创建，快照留空供稍后手动拉取
      }
    }
    const now = new Date();
    const [row] = await db
      .insert(externalConfigs)
      .values({
        name: v.value.name!,
        url: v.value.url!,
        remark: v.value.remark ?? null,
        ...(snapshot
          ? {
              lastConfigJson: snapshot.text,
              lastFetchVia: snapshot.via,
              lastFetchedAt: now,
              updatedAt: now,
            }
          : {}),
      })
      .returning();
    return c.json(toDto(row!), 201);
  });

  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的外部数据源 id" }, 400);
    }
    const body = await c.req.json().catch(() => null);
    const v = validateInput(body, { partial: true });
    if (!v.ok) return c.json({ error: v.error }, 400);
    if (Object.keys(v.value).length === 0) {
      return c.json({ error: "没有需要更新的字段" }, 400);
    }
    const [row] = await db
      .update(externalConfigs)
      .set({
        ...v.value,
        remark: v.value.remark ?? null,
        updatedAt: new Date(),
      })
      .where(eq(externalConfigs.id, id))
      .returning();
    if (!row) return c.json({ error: "外部数据源不存在" }, 404);
    return c.json(toDto(row));
  });

  router.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的外部数据源 id" }, 400);
    }
    const [row] = await db.delete(externalConfigs).where(eq(externalConfigs.id, id)).returning();
    if (!row) return c.json({ error: "外部数据源不存在" }, 404);
    return c.json({ ok: true });
  });

  // 读取最近一次拉取的配置原文快照（不访问网络，前端 JSON 树展示）
  // 前端直连会有 CORS 与可达性问题，必须经服务端代理拉取。
  router.get("/:id/raw", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的外部数据源 id" }, 400);
    }
    const [record] = await db.select().from(externalConfigs).where(eq(externalConfigs.id, id));
    if (!record) return c.json({ error: "外部数据源不存在" }, 404);
    return c.json({
      text: record.lastConfigJson,
      via: record.lastFetchVia,
      fetchedAt: record.lastFetchedAt ? record.lastFetchedAt.toISOString() : null,
    });
  });

  // 重新拉取配置原文并覆盖快照（更新前由前端让用户确认）。
  // 抓取结果落库，供列表标记与解析页 JSON 区块复用。
  router.post("/:id/raw", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的外部数据源 id" }, 400);
    }
    const [record] = await db.select().from(externalConfigs).where(eq(externalConfigs.id, id));
    if (!record) return c.json({ error: "外部数据源不存在" }, 404);

    try {
      const fetched = await fetchConfigText(record.url, fetchFn);
      const now = new Date();
      await db
        .update(externalConfigs)
        .set({
          lastConfigJson: fetched.text,
          lastFetchVia: fetched.via,
          lastFetchedAt: now,
          updatedAt: now,
        })
        .where(eq(externalConfigs.id, id));
      return c.json({
        text: fetched.text,
        via: fetched.via,
        fetchedAt: now.toISOString(),
      });
    } catch (err) {
      return c.json({ error: `抓取失败：${String((err as Error).message ?? err)}` }, 502);
    }
  });

  // 解析已保存的配置原文（详情页用）：只读快照，不访问网络、不查库、不补全 spider host
  router.get("/:id/parsed", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的外部数据源 id" }, 400);
    }
    const [record] = await db.select().from(externalConfigs).where(eq(externalConfigs.id, id));
    if (!record) return c.json({ error: "外部数据源不存在" }, 404);
    if (record.lastConfigJson === null) {
      return c.json({ error: "该外部数据源还没有配置原文快照，请先重新拉取" }, 422);
    }
    let parsed;
    try {
      parsed = parseTvboxConfig(record.lastConfigJson, { baseUrl: record.url });
    } catch (err) {
      return c.json({ error: `解析失败：${String((err as Error).message ?? err)}` }, 422);
    }
    return c.json({
      ...(await annotateParsedWithExisting(db, parsed)),
      via: record.lastFetchVia,
      fetchedAt: record.lastFetchedAt ? record.lastFetchedAt.toISOString() : null,
    });
  });

  // 地址级检测：抓取地址并尝试解析，把最新结果写回记录（仅地址级，站点级不落库）
  router.post("/:id/check", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: "非法的外部数据源 id" }, 400);
    }
    const [record] = await db.select().from(externalConfigs).where(eq(externalConfigs.id, id));
    if (!record) return c.json({ error: "外部数据源不存在" }, 404);
    return c.json(await checkAndPersist(db, record, fetchFn));
  });

  app.route("/api/external-configs", router);
}
