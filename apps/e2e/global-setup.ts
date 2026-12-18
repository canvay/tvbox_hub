import { request } from "@playwright/test";
import { E2E_ADMIN, E2E_STORAGE_STATE } from "./playwright.config";

/**
 * 每个分片只做一次 API 登录，把会话写成 Playwright storageState。
 * webServer 在 globalSetup 之前启动，因此这里的服务端已就绪。
 * 会话是 HS256 JWT、无服务端会话表，同一密钥下各分片的临时库都认这份 cookie。
 */
export default async function globalSetup() {
  const apiPort = Number(process.env.E2E_API_PORT ?? 3199);
  const ctx = await request.newContext({ baseURL: `http://localhost:${apiPort}` });
  try {
    const res = await ctx.post("/api/auth/login", {
      data: { username: E2E_ADMIN.username, password: E2E_ADMIN.password },
    });
    if (!res.ok()) throw new Error(`E2E 预登录失败：HTTP ${res.status()}`);
    await ctx.storageState({ path: E2E_STORAGE_STATE });
  } finally {
    await ctx.dispose();
  }
}
