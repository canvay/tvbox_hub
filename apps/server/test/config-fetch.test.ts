import { describe, it, expect } from "vitest";
import { fetchConfigText, fetchRemoteText } from "../src/config-fetch.js";
import { TVBOX_UA } from "../src/user-agent.js";

const CONFIG = JSON.stringify({
  spider: "https://example.com/spider.jar",
  sites: [{ key: "a", name: "好站", type: 1, api: "https://a.example.com/api.php/provide/vod" }],
});
/** 社区短链对浏览器 UA 返回的导航/留言页 */
const LANDING =
  '<!DOCTYPE html>\n<html lang="zh-CN"><head><title>数据源 · 接口</title></head></html>';

/** 记录每次请求的 UA；按 UA 决定返回导流页还是配置原文 */
function uaAwareFetch(respond: (ua: string) => Response) {
  const seen: string[] = [];
  const fetchFn: typeof fetch = async (_input, init) => {
    const headers = init?.headers as Record<string, string> | undefined;
    const ua = headers?.["User-Agent"] ?? "";
    seen.push(ua);
    return respond(ua);
  };
  return { fetchFn, seen };
}

describe("配置抓取 UA 导流回退", () => {
  it("命中 HTML 导流页时换 okhttp 重试，via 标注回退来源", async () => {
    const { fetchFn, seen } = uaAwareFetch(
      (ua) => new Response(ua === "okhttp/3.15" ? CONFIG : LANDING, { status: 200 }),
    );

    const result = await fetchConfigText("http://example.top", fetchFn);

    expect(result.text).toBe(CONFIG);
    expect(result.via).toBe("直连 · okhttp");
    expect(seen).toEqual([TVBOX_UA, "okhttp/3.15"]);
  });

  it("全部候选 UA 都被导流时汇总导流原因", async () => {
    const { fetchFn, seen } = uaAwareFetch(() => new Response(LANDING, { status: 200 }));

    await expect(fetchConfigText("http://example.top", fetchFn)).rejects.toThrow(
      /所有来源均失败.*响应是 HTML 页面（疑似按 UA 导流）/,
    );
    expect(seen).toHaveLength(3);
  });

  it("未开启 uaFallback 时不重复请求", async () => {
    const { fetchFn, seen } = uaAwareFetch(() => new Response(LANDING, { status: 200 }));

    await expect(fetchRemoteText("http://example.top", fetchFn)).rejects.toThrow(
      /响应是 HTML 页面/,
    );
    expect(seen).toEqual([TVBOX_UA]);
  });

  it("网络错误与 HTTP 错误不触发 UA 重试", async () => {
    const broken: typeof fetch = async () => {
      throw new Error("connection reset");
    };
    const seen: string[] = [];
    const counting: typeof fetch = async (_input, init) => {
      const headers = init?.headers as Record<string, string> | undefined;
      seen.push(headers?.["User-Agent"] ?? "");
      throw new Error("connection reset");
    };
    await expect(
      fetchRemoteText("http://example.top", broken, { uaFallback: true }),
    ).rejects.toThrow(/connection reset/);
    await expect(fetchConfigText("http://example.top", counting)).rejects.toThrow(
      /connection reset/,
    );
    expect(seen).toEqual([TVBOX_UA]);

    const httpFail: typeof fetch = async () => new Response("nope", { status: 403 });
    await expect(fetchConfigText("http://example.top", httpFail)).rejects.toThrow(/HTTP 403/);
  });

  it("普通配置源仍是一次直连，via 保持「直连」", async () => {
    const { fetchFn, seen } = uaAwareFetch(() => new Response(CONFIG, { status: 200 }));

    const result = await fetchConfigText("https://example.com/c.json", fetchFn);

    expect(result.text).toBe(CONFIG);
    expect(result.via).toBe("直连");
    expect(seen).toHaveLength(1);
  });
});
