import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { SESSION_COOKIE } from "../src/auth/index.js";
import { createDb, migrateDb } from "../src/db/index.js";
import { resourceSites } from "../src/db/schema.js";
import type { ResourceSite } from "@tvbox-hub/shared";

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const authConfig = {
  username: "admin",
  password: "secret123",
  secret: "test-secret",
  ttlHours: 1,
};

interface CheckResult {
  siteId: number;
  name: string;
  ok: boolean;
  latencyMs: number;
  reason?: string;
}

interface CheckRecord {
  ok: boolean;
  latencyMs: number;
  checkedAt: string;
}

/** 构造带登录态的内存库 app；fetchFn 只响应探测请求本身 */
async function makeApp(fetchFn: typeof fetch) {
  const appDb = createDb(":memory:");
  migrateDb(appDb);
  const app = createApp({ db: appDb, auth: authConfig, fetchFn });
  const login = await app.request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password: "secret123" }),
    headers: { "Content-Type": "application/json" },
  });
  const cookie = `${SESSION_COOKIE}=${login.headers.get("set-cookie")!.split(";")[0]!.split("=").slice(1).join("=")}`;
  const req = (path: string, init?: RequestInit) =>
    app.request(path, {
      ...init,
      headers: { "Content-Type": "application/json", Cookie: cookie, ...init?.headers },
    });
  const addSite = async (host: string, name: string): Promise<ResourceSite> => {
    const res = await req("/api/resource-sites", {
      method: "POST",
      body: JSON.stringify({ host, name }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as ResourceSite;
  };
  const recordsOf = async (id: number): Promise<CheckRecord[]> => {
    const res = await req(`/api/resource-sites/${id}/health-records`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { items: CheckRecord[] }).items;
  };
  return { req, addSite, recordsOf };
}

/** 上游站点可达：返回一个带标题的页面 */
const reachableFetch: typeof fetch = async () =>
  new Response("<html><title>站点</title></html>", { status: 200 });

describe("测试 seam：服务端进程（真实入口 index.ts + 临时库）", () => {
  const dir = mkdtempSync(join(tmpdir(), "tvbox-hub-schedule-"));
  const dbPath = join(dir, "schedule.db");
  /** 本地 HTTP 服务扮演真实站点的 host，记录服务端进程对它的请求数 */
  let siteServer: Server;
  let siteHits = 0;
  let child: ChildProcess | undefined;
  let serverOutput = "";

  /** 结束服务端进程并等它退出（否则临时库文件在 Windows 上仍被占用） */
  async function stopServer(): Promise<void> {
    if (!child || child.exitCode !== null) return;
    const exiting = new Promise<void>((done) => child!.once("exit", () => done()));
    child.kill();
    await exiting;
  }

  afterAll(async () => {
    await stopServer();
    await new Promise<void>((done) => siteServer.close(() => done()));
    rmSync(dir, { recursive: true, force: true });
  });

  it("服务启动与运行期间都不会自动触发站点检测", async () => {
    // 站点 host 指向本地服务：服务端进程一旦探测，这里就能数到请求
    siteHits = 0;
    siteServer = await new Promise<Server>((done) => {
      const server = createServer((_req, res) => {
        siteHits += 1;
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<html><title>本地站点</title></html>");
      });
      server.listen(0, "127.0.0.1", () => done(server));
    });
    const sitePort = (siteServer.address() as AddressInfo).port;

    const seed = createDb(dbPath);
    migrateDb(seed);
    await seed.db.insert(resourceSites).values({ host: `127.0.0.1:${sitePort}`, name: "本地站点" });
    seed.sqlite.close();

    const serverPort = await new Promise<number>((done) => {
      const probe = createServer();
      probe.listen(0, "127.0.0.1", () => {
        const { port } = probe.address() as AddressInfo;
        probe.close(() => done(port));
      });
    });

    // 即使给了极短的检测间隔，服务端也不应据此安排任何检测
    child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: serverDir,
      env: {
        ...process.env,
        PORT: String(serverPort),
        DB_PATH: dbPath,
        SESSION_SECRET: "schedule-test-secret",
        HEALTH_CHECK_INTERVAL_HOURS: "0.0001",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (chunk: Buffer) => (serverOutput += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => (serverOutput += chunk.toString()));

    const started = Date.now();
    while (true) {
      if (child.exitCode !== null) throw new Error(`服务端进程提前退出：\n${serverOutput}`);
      const ready = await fetch(`http://127.0.0.1:${serverPort}/api/ping`)
        .then((res) => res.ok)
        .catch(() => false);
      if (ready) break;
      if (Date.now() - started > 20_000) throw new Error(`服务端未就绪：\n${serverOutput}`);
      await sleep(100);
    }

    // 启动阶段没有顺带检测
    expect(siteHits).toBe(0);

    // 运行期间：等待时间远超上面配置的间隔（0.0001 小时 ≈ 0.36 秒）
    await sleep(1_200);
    expect(siteHits).toBe(0);
  }, 40_000);
});

describe("测试 seam：Hono app 内存请求（手动检测）", () => {
  it("手动单条检测仍可用：写入检测记录并更新健康状态", async () => {
    const { req, addSite, recordsOf } = await makeApp(reachableFetch);
    const site = await addSite("manual-one.example.com", "单条检测站");

    const res = await req(`/api/resource-sites/${site.id}/check`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as CheckResult).ok).toBe(true);

    const records = await recordsOf(site.id);
    expect(records).toHaveLength(1);
    expect(records[0]!.ok).toBe(true);

    const list = (await (await req("/api/resource-sites?health=ok")).json()) as {
      items: Array<{ id: number }>;
    };
    expect(list.items.map((s) => s.id)).toEqual([site.id]);
  });

  it("手动批量检测仍可用：所选站点各写入一条检测记录", async () => {
    const { req, addSite, recordsOf } = await makeApp(reachableFetch);
    const a = await addSite("manual-batch-a.example.com", "批量检测站甲");
    const b = await addSite("manual-batch-b.example.com", "批量检测站乙");

    const res = await req("/api/resource-sites/batch/check", {
      method: "POST",
      body: JSON.stringify({ ids: [a.id, b.id] }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { checked: number; missing: number; results: unknown[] };
    expect(body.checked).toBe(2);

    expect(await recordsOf(a.id)).toHaveLength(1);
    expect(await recordsOf(b.id)).toHaveLength(1);
  });

  it("手动全部检测仍可用：每个站点各写入一条检测记录", async () => {
    const { req, addSite, recordsOf } = await makeApp(reachableFetch);
    const a = await addSite("manual-all-a.example.com", "全部检测站甲");
    const b = await addSite("manual-all-b.example.com", "全部检测站乙");

    const res = await req("/api/resource-sites/check-all", { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { checked: number; results: unknown[] };
    expect(body.checked).toBe(2);

    expect(await recordsOf(a.id)).toHaveLength(1);
    expect(await recordsOf(b.id)).toHaveLength(1);
  });
});
