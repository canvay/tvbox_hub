import { readdir, readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { createDb, migrateDb } from "../src/db/index.js";

/**
 * #186 上架 / 下架：四类实体的状态筛选、单条切换与批量上架 / 下架，
 * 以及旧术语清理与范围外实体的回归核对。
 */

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

type Req = (path: string, init?: RequestInit) => Promise<Response>;

async function makeApp(fetchFn: typeof fetch = async () => new Response("ok", { status: 200 })) {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig, fetchFn });
  const login = await app.request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "secret123" }),
    headers: { "Content-Type": "application/json" },
  });
  const cookie = `${SESSION_COOKIE}=${login.headers.get("set-cookie")!.split(";")[0]!.split("=").slice(1).join("=")}`;
  const req: Req = (path, init) =>
    app.request(path, {
      ...init,
      headers: { "Content-Type": "application/json", Cookie: cookie, ...init?.headers },
    });
  const post = async <T>(path: string, body: unknown): Promise<T> => {
    const res = await req(path, { method: "POST", body: JSON.stringify(body) });
    if (res.status !== 201) throw new Error(`${path} → ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  };
  return { req, post, appDb };
}

interface ListingEntityCase {
  name: string;
  listPath: string;
  batchPath: string;
  createPath: string;
  createBody: (suffix: string) => Record<string, unknown>;
  itemPath: (id: number) => string;
}

const ENTITIES: ListingEntityCase[] = [
  {
    name: "站点",
    listPath: "/api/resource-sites",
    batchPath: "/api/resource-sites/batch/listing-status",
    createPath: "/api/resource-sites",
    createBody: (suffix) => ({ host: `${suffix}.example.com`, name: suffix }),
    itemPath: (id) => `/api/resource-sites/${id}`,
  },
  {
    name: "站点接口",
    listPath: "/api/sites",
    batchPath: "/api/sites/batch/listing-status",
    createPath: "/api/sites",
    createBody: (suffix) => ({
      name: suffix,
      type: 1,
      url: `https://${suffix}.example.com/api.php`,
    }),
    itemPath: (id) => `/api/sites/${id}`,
  },
  {
    name: "频道组",
    listPath: "/api/lives",
    batchPath: "/api/lives/batch/listing-status",
    createPath: "/api/lives",
    createBody: (suffix) => ({ name: suffix }),
    itemPath: (id) => `/api/lives/${id}`,
  },
  {
    name: "频道",
    listPath: "/api/lives/channels",
    batchPath: "/api/lives/channels/batch/listing-status",
    createPath: "/api/lives/channels",
    createBody: (suffix) => ({
      name: suffix,
      urls: [`https://${suffix}.example.com/live.m3u8`],
    }),
    itemPath: (id) => `/api/lives/channels/${id}`,
  },
];

type ListingItem = { id: number; listingStatus: string; updatedAt: string };

async function listItems(req: Req, path: string): Promise<ListingItem[]> {
  const body = (await (await req(path)).json()) as { items: ListingItem[] };
  return body.items;
}

function expectIds(items: ListingItem[], ids: number[]) {
  expect(items.map((i) => i.id).sort((a, b) => a - b)).toEqual([...ids].sort((a, b) => a - b));
}

describe("四类实体的上架状态筛选与批量操作", () => {
  for (const entity of ENTITIES) {
    describe(entity.name, () => {
      it("新建默认下架，列表可按 listingStatus 筛选，非法值返回 400", async () => {
        const { req, post } = await makeApp();
        const first = await post<ListingItem>(entity.createPath, entity.createBody("first"));
        const second = await post<ListingItem>(entity.createPath, entity.createBody("second"));
        expect(first.listingStatus).toBe("unlisted");
        expect(second.listingStatus).toBe("unlisted");

        expectIds(await listItems(req, `${entity.listPath}?listingStatus=unlisted`), [
          first.id,
          second.id,
        ]);
        expect(await listItems(req, `${entity.listPath}?listingStatus=listed`)).toEqual([]);
        expect((await req(`${entity.listPath}?listingStatus=invalid`)).status).toBe(400);
      });

      it("批量上架/下架返回 updated、skipped、missing 且只影响目标条目", async () => {
        const { req, post } = await makeApp();
        const a = await post<ListingItem>(entity.createPath, entity.createBody("a"));
        const b = await post<ListingItem>(entity.createPath, entity.createBody("b"));
        const c = await post<ListingItem>(entity.createPath, entity.createBody("c"));

        const batch = async (ids: number[], listingStatus: string) => {
          const res = await req(entity.batchPath, {
            method: "POST",
            body: JSON.stringify({ ids, listingStatus }),
          });
          if (res.status !== 200)
            throw new Error(`${entity.batchPath} → ${res.status}: ${await res.text()}`);
          return (await res.json()) as {
            updated: number;
            skipped: number;
            missing: number;
          };
        };

        expect(await batch([a.id, b.id, 99999], "listed")).toEqual({
          updated: 2,
          skipped: 0,
          missing: 1,
        });
        expectIds(await listItems(req, `${entity.listPath}?listingStatus=listed`), [a.id, b.id]);
        expectIds(await listItems(req, `${entity.listPath}?listingStatus=unlisted`), [c.id]);

        // 已是目标状态的行计为 skipped，不重复写库
        expect(await batch([a.id, b.id], "listed")).toEqual({
          updated: 0,
          skipped: 2,
          missing: 0,
        });
        expect(await batch([a.id, c.id], "unlisted")).toEqual({
          updated: 1,
          skipped: 1,
          missing: 0,
        });
        expectIds(await listItems(req, `${entity.listPath}?listingStatus=unlisted`), [a.id, c.id]);

        // 非法入参
        expect(
          (
            await req(entity.batchPath, {
              method: "POST",
              body: JSON.stringify({ ids: [a.id], listingStatus: "approved" }),
            })
          ).status,
        ).toBe(400);
        expect(
          (
            await req(entity.batchPath, {
              method: "POST",
              body: JSON.stringify({ ids: [0], listingStatus: "listed" }),
            })
          ).status,
        ).toBe(400);
      });

      it("单条编辑接口可切换上架状态", async () => {
        const { req, post } = await makeApp();
        const item = await post<ListingItem>(entity.createPath, entity.createBody("single"));
        const res = await req(entity.itemPath(item.id), {
          method: "PUT",
          body: JSON.stringify({ listingStatus: "listed" }),
        });
        if (res.status !== 200)
          throw new Error(`PUT ${entity.itemPath(item.id)} → ${res.status}: ${await res.text()}`);
        const updated = (await res.json()) as ListingItem;
        expect(updated.listingStatus).toBe("listed");
        expectIds(await listItems(req, `${entity.listPath}?listingStatus=listed`), [item.id]);
      });
    });
  }
});

describe("范围外实体不设上架状态", () => {
  it("外部直播源、解析器、Jar 包、直播订阅、flags、壁纸均无 listingStatus", async () => {
    const { req, post } = await makeApp();
    const liveSource = await post<Record<string, unknown>>("/api/external-live-sources", {
      name: "外部直播",
      url: "https://outside.example.com/live.txt",
    });
    const parse = await post<Record<string, unknown>>("/api/parses", {
      name: "解析器",
      type: 0,
      url: "https://outside.example.com/parse.js",
    });
    const jar = await post<Record<string, unknown>>("/api/settings-pools/spider-jars", {
      name: "爬虫包",
      url: "https://outside.example.com/spider.jar",
    });
    const subscription = await post<Record<string, unknown>>("/api/live-subscriptions", {
      name: "订阅",
      slug: "outside-sub",
    });
    const flag = await post<Record<string, unknown>>("/api/settings-pools/flags", {
      value: "outside_flag",
    });
    const wallpaper = await post<Record<string, unknown>>("/api/settings-pools/wallpapers", {
      name: "壁纸",
      url: "https://outside.example.com/wall.jpg",
    });

    for (const [name, dto] of Object.entries({
      liveSource,
      parse,
      jar,
      subscription,
      flag,
      wallpaper,
    })) {
      expect(dto, name).not.toHaveProperty("listingStatus");
    }
    const pools = (await (await req("/api/settings-pools")).json()) as Record<string, unknown>;
    expect(pools).not.toHaveProperty("listingStatus");
    expect(pools).not.toHaveProperty("listingStatuses");
  });
});

describe("术语清理", () => {
  const TEXT_EXT = new Set([
    ".ts",
    ".tsx",
    ".js",
    ".mjs",
    ".json",
    ".md",
    ".css",
    ".html",
    ".sql",
    ".yml",
    ".yaml",
  ]);
  const SKIP_DIRS = new Set([
    "node_modules",
    ".git",
    "dist",
    "scalar",
    "test-results",
    "playwright-report",
    "blob-report",
    "storybook-static",
  ]);

  async function collectFiles(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) out.push(...(await collectFiles(join(dir, entry.name))));
      } else if (TEXT_EXT.has(extname(entry.name))) {
        out.push(join(dir, entry.name));
      }
    }
    return out;
  }

  // 全仓扫描在并行测试负载下可能超过默认 5s，放宽单一用例超时（#212）
  it("全仓（除 v1 历史记录）不含旧整理状态术语残留", async () => {
    const forbidden = "\u5ba1\u6838";
    const root = resolve(process.cwd(), "../..");
    const files = (await collectFiles(root)).filter(
      (f) => !f.endsWith("pnpm-lock.yaml") && !f.endsWith("docs/specs/v1.md"),
    );
    const residuals: string[] = [];
    for (const file of files) {
      const text = await readFile(file, "utf8");
      if (text.includes(forbidden)) residuals.push(file.slice(root.length + 1).replace(/\\/g, "/"));
    }
    expect(residuals).toEqual([]);
  }, 20_000);
});
