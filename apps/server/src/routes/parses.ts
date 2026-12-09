import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { PARSE_TYPES, type Parse, type ParseType } from "@tvbox-hub/shared";
import type { AppDatabase } from "../db/index.js";
import { parses } from "../db/schema.js";

const NAME_MAX = 50;
const URL_MAX = 200;

function toDto(row: {
  id: number;
  name: string;
  type: number;
  url: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}): Parse {
  return {
    id: row.id,
    name: row.name,
    type: row.type as ParseType,
    url: row.url,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** 解析器管理路由（/api/parses/*，受登录保护） */
export function registerParseRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  // 列表（按 id 升序，与配置输出顺序一致）
  router.get("/", async (c) => {
    const rows = await db.select().from(parses).orderBy(asc(parses.id));
    return c.json({ items: rows.map(toDto) });
  });

  router.post("/", async (c) => {
    const body = await c.req
      .json<{ name?: string; type?: unknown; url?: string; enabled?: boolean }>()
      .catch(() => null);
    const name = body?.name?.trim();
    const url = body?.url?.trim();
    if (!name) return c.json({ error: "解析器名称不能为空" }, 400);
    if (name.length > NAME_MAX) return c.json({ error: `名称不能超过 ${NAME_MAX} 字` }, 400);
    if (!PARSE_TYPES.includes(body?.type as ParseType)) {
      return c.json({ error: `类型必须是 ${PARSE_TYPES.join("/")} 之一` }, 400);
    }
    if (!url) return c.json({ error: "解析地址不能为空" }, 400);
    if (url.length > URL_MAX) return c.json({ error: `解析地址不能超过 ${URL_MAX} 字` }, 400);
    if (body?.enabled !== undefined && typeof body.enabled !== "boolean") {
      return c.json({ error: "启用状态必须是布尔值" }, 400);
    }

    const [row] = await db
      .insert(parses)
      .values({
        name,
        type: body!.type as ParseType,
        url,
        enabled: body?.enabled ?? true,
      })
      .returning();
    return c.json(toDto(row!), 201);
  });

  router.put("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的解析器 id" }, 400);
    const body = await c.req
      .json<{ name?: string; type?: unknown; url?: string; enabled?: boolean }>()
      .catch(() => null);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (body?.name !== undefined) {
      const name = body.name.trim();
      if (!name) return c.json({ error: "解析器名称不能为空" }, 400);
      if (name.length > NAME_MAX) return c.json({ error: `名称不能超过 ${NAME_MAX} 字` }, 400);
      patch.name = name;
    }
    if (body?.type !== undefined) {
      if (!PARSE_TYPES.includes(body.type as ParseType)) {
        return c.json({ error: `类型必须是 ${PARSE_TYPES.join("/")} 之一` }, 400);
      }
      patch.type = body.type;
    }
    if (body?.url !== undefined) {
      const url = body.url.trim();
      if (!url) return c.json({ error: "解析地址不能为空" }, 400);
      if (url.length > URL_MAX) return c.json({ error: `解析地址不能超过 ${URL_MAX} 字` }, 400);
      patch.url = url;
    }
    if (body?.enabled !== undefined) {
      if (typeof body.enabled !== "boolean") return c.json({ error: "启用状态必须是布尔值" }, 400);
      patch.enabled = body.enabled;
    }
    const [row] = await db.update(parses).set(patch).where(eq(parses.id, id)).returning();
    if (!row) return c.json({ error: "解析器不存在" }, 404);
    return c.json(toDto(row));
  });

  router.delete("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "非法的解析器 id" }, 400);
    const [row] = await db.delete(parses).where(eq(parses.id, id)).returning();
    if (!row) return c.json({ error: "解析器不存在" }, 404);
    return c.json({ ok: true });
  });

  app.route("/api/parses", router);
}
