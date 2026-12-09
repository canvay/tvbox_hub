import { Hono } from "hono";
import {
  getDefaultMembers,
  setDefaultMembers,
} from "../profiles/membership.js";
import type { AppDatabase } from "../db/index.js";
import type { ProfileMembers } from "@tvbox-hub/shared";

/**
 * 方案端点（票 13 范围：默认方案的成员读写）。
 * 票 14 扩展：方案 CRUD、slug 校验、自定义方案输出。
 */
export function registerProfileRoutes(app: Hono, { db }: AppDatabase) {
  const router = new Hono();

  // 默认方案成员集合读取
  router.get("/default/members", async (c) => {
    const members = await getDefaultMembers(db);
    return c.json(members);
  });

  // 默认方案成员集合整体替换（校验：必须是数字数组）
  router.put("/default/members", async (c) => {
    const body = await c.req.json<Partial<ProfileMembers>>().catch(() => null);
    const siteIds = body?.siteIds ?? [];
    const channelIds = body?.channelIds ?? [];
    const parseIds = body?.parseIds ?? [];
    const isIdArray = (a: unknown) =>
      Array.isArray(a) && a.every((n) => Number.isInteger(n) && n > 0);
    if (!isIdArray(siteIds) || !isIdArray(channelIds) || !isIdArray(parseIds)) {
      return c.json({ error: "成员集合必须是正整数 id 数组" }, 400);
    }
    await setDefaultMembers(db, { siteIds, channelIds, parseIds });
    const members = await getDefaultMembers(db);
    return c.json(members);
  });

  app.route("/api/profiles", router);
}
