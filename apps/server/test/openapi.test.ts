import { describe, it, expect } from "vitest";
import { createApp } from "../src/app.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { openapiSpec } from "../src/openapi.js";

const HTTP_METHODS = ["get", "post", "put", "delete", "patch"] as const;

/** 把 Hono 的 `:id` 路径参数规范化为 OpenAPI 的 `{id}` */
function normalizePath(path: string) {
  return path.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

/** spec 中声明的「方法 路径」集合 */
function specOperations() {
  const operations: string[] = [];
  for (const [path, item] of Object.entries(openapiSpec.paths)) {
    for (const method of Object.keys(item)) {
      if ((HTTP_METHODS as readonly string[]).includes(method)) {
        operations.push(`${method.toUpperCase()} ${path}`);
      }
    }
  }
  return new Set(operations);
}

/** 应用实际注册的 /api 路由集合（去重） */
function registeredOperations() {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  // 与生产一致：带鉴权时才会注册 auth 三件套
  const app = createApp({
    db: appDb,
    auth: { username: "admin", password: "secret123", secret: "test-secret", ttlHours: 1 },
  });
  const operations = app.routes
    .filter((r) => r.path.startsWith("/api/"))
    .filter((r) => (HTTP_METHODS as readonly string[]).includes(r.method.toLowerCase()))
    .map((r) => `${r.method.toUpperCase()} ${normalizePath(r.path)}`);
  return new Set(operations);
}

describe("OpenAPI 规范", () => {
  it("覆盖所有已注册的 /api 路由（无遗漏、无多余）", () => {
    const actual = registeredOperations();
    const spec = specOperations();

    const missing = [...actual].filter((op) => !spec.has(op)).sort();
    const extra = [...spec].filter((op) => !actual.has(op)).sort();

    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
  });

  it("声明 cookie 鉴权方案与全局 security", () => {
    // 公开端点之外的请求依赖 tvbox_hub_session cookie
    const components = openapiSpec.components as Record<string, unknown>;
    const securitySchemes = components.securitySchemes as Record<string, unknown>;
    expect(securitySchemes.cookieAuth).toMatchObject({
      type: "apiKey",
      in: "cookie",
      name: "tvbox_hub_session",
    });
    expect(openapiSpec.security).toEqual([{ cookieAuth: [] }]);
  });

  it("公开端点不要求鉴权", () => {
    const publicOps = [
      ["/api/ping", "get"],
      ["/api/auth/login", "post"],
      ["/api/auth/me", "get"],
      ["/api/auth/logout", "post"],
      ["/api/config/live.txt", "get"],
      ["/api/config/repo.json", "get"],
      ["/api/config/p/{file}", "get"],
      ["/api/live/s/{file}", "get"],
    ] as const;
    for (const [path, method] of publicOps) {
      const op = openapiSpec.paths[path]?.[method] as { security?: unknown } | undefined;
      expect(op, `${method.toUpperCase()} ${path} 未声明`).toBeDefined();
      expect(op!.security, `${method.toUpperCase()} ${path} 应公开`).toEqual([]);
    }
  });
});

describe("文档页路由", () => {
  it("GET /docs 返回 Scalar 页面，并指向仓库自带的 UMD 资源", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const app = createApp({ db: appDb });

    const res = await app.request("/docs");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("TVBox Hub API");
    expect(html).toContain("/scalar/standalone.min.js");
    expect(html).toContain("/docs/openapi.json");
  });

  it("GET /docs/openapi.json 返回可解析的规范", async () => {
    const appDb = createDb(":memory:");
    migrateDb(appDb);
    const app = createApp({ db: appDb });

    const res = await app.request("/docs/openapi.json");
    expect(res.status).toBe(200);
    const doc = (await res.json()) as { openapi?: string; paths?: Record<string, unknown> };
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths ?? {}).length).toBeGreaterThan(0);
  });
});
