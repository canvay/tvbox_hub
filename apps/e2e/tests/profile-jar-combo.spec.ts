import { test, expect } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";

/**
 * 组合方案旅程：选中 Jar 包后展开包内 Java 接口，勾选加入方案成员，
 * 保存后配置输出该站点且顶层 spider 指向所选包。
 */
test("组合方案：选 Jar 包后勾选包内 Java 接口入成员并输出", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("用户名").fill(E2E_ADMIN.username);
  await page.getByPlaceholder("密码").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText("服务端状态")).toBeVisible();

  // 建一个 Jar 包 + 两条绑定它的 Java 接口（一条进方案、一条不进）
  const jarRes = await page.request.post("/api/settings-pools/spider-jars", {
    data: { name: "e2e组合包", url: "https://e2e-combo.example.com/spider.jar;md5;abc" },
  });
  expect(jarRes.status()).toBe(201);
  const jar = (await jarRes.json()) as { id: number };
  const mkJava = async (name: string) => {
    const res = await page.request.post("/api/sites", {
      data: { name, type: 3, url: `csp_${name}`, spiderType: "java", jarId: jar.id },
    });
    expect(res.status()).toBe(201);
    return (await res.json()) as { id: number };
  };
  const inProfile = await mkJava("e2e组合接口甲");
  const notInProfile = await mkJava("e2e组合接口乙");

  await page.getByRole("link", { name: "接口方案", exact: true }).click();
  await page.getByRole("button", { name: "新建方案" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("方案名称").fill("e2e组合方案");
  await dialog.getByLabel(/slug/).fill("e2e-combo-plan");
  await dialog.getByRole("button", { name: "创建" }).click();
  // 记下方案 id，结束时清理，避免影响后续旅程的通用「删除」选择器
  const profiles = (await (
    await page.request.get("/api/profiles")
  ).json()) as { items: Array<{ id: number; slug: string }> };
  const comboProfileId = profiles.items.find((p) => p.slug === "e2e-combo-plan")!.id;
  await page.getByTestId("edit-profile").click();
  await expect(page.getByText("编辑方案：e2e组合方案")).toBeVisible();

  // 选包 → 展开包内 Java 接口，勾选其中一条
  await page.getByLabel("Spider jar（单选，可不设）").click();
  await page.getByRole("option", { name: "e2e组合包" }).click();
  const comboCheck = page.getByRole("checkbox", { name: "选择包内接口 e2e组合接口甲" });
  await expect(comboCheck).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "选择包内接口 e2e组合接口乙" })).toBeVisible();
  await comboCheck.check();

  await page.getByRole("button", { name: "保存方案" }).click();
  await expect(page.getByText("方案已保存")).toBeVisible();

  // 输出：顶层 spider 指向所选包，成员含甲不含乙
  const cfg = (await (await page.request.get("/api/config/p/e2e-combo-plan.json")).json()) as {
    spider: string;
    sites: Array<{ name: string; jar: string | null }>;
  };
  expect(cfg.spider).toBe("https://e2e-combo.example.com/spider.jar;md5;abc");
  expect(cfg.sites.some((s) => s.name === "e2e组合接口甲")).toBe(true);
  expect(cfg.sites.some((s) => s.name === "e2e组合接口乙")).toBe(false);
  // 该接口绑定 Jar 与顶层 spider 同包 → 输出省略接口 jar
  expect(cfg.sites.find((s) => s.name === "e2e组合接口甲")!.jar).toBeFalsy();

  // 站点接口列表页：Java 接口地址列显示所属 Jar（用「→」连接）
  await page.getByRole("link", { name: "影视接口", exact: true }).click();
  const siteRow = page.getByRole("row", { name: /e2e组合接口甲/ });
  await expect(siteRow).toContainText("→");
  await expect(siteRow).toContainText("e2e组合包");
  await page.getByRole("link", { name: "接口方案", exact: true }).click();

  const members = (await (
    await page.request.get("/api/profiles/e2e-combo-plan/members")
  ).json()) as { siteIds: number[] };
  expect(members.siteIds).toContain(inProfile.id);

  // 清理：删除方案、两个 Java 接口与 Jar 包，恢复干净状态
  await page.request.delete(`/api/profiles/${comboProfileId}`);
  await page.request.delete(`/api/sites/${inProfile.id}`);
  await page.request.delete(`/api/sites/${notInProfile.id}`);
  await page.request.delete(`/api/settings-pools/spider-jars/${jar.id}`);
});
