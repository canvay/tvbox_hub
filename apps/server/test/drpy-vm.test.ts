import { describe, it, expect } from "vitest";
import { testAction, testFull } from "../src/health/drpy-vm.js";

const FUNCTION_RULE = `
var host = 'https://res.example.com'
var rule = {
  title: '测试爬虫', host: host,
  url: '/api.php', searchUrl: '/api.php?wd=**', searchable: 1,
  home: function (pg) { return request(host + '/api.php?ac=list&pg=' + pg) },
  search: function (wd) { return request(host + '/api.php?wd=' + wd) }
}
`;
const DECLARATIVE_RULE = `
var rule = { title: '声明式', host: 'https://res.example.com', url: '/list', searchUrl: '/s?wd=**' }
`;
/** ESM 规则：export default + 模块级 host + drpy 的 req(url, {headers}) */
const ESM_RULE = `
let host = 'https://res.example.com'
const init = async () => {}
const home = async () => {
  const resp = await req(host + '/api', { headers: { Referer: host } })
  return resp.content
}
const search = async (wd) => {
  const resp = await req(host + '/search?wd=' + wd)
  return resp.content
}
export default { init, home, search }
`;

const okFetch: typeof fetch = async () =>
  new Response('{"code":1,"list":[{"vod_id":1}]}', { status: 200 });

describe("drpy-vm 生命周期精测", () => {
  it("init：加载规则并解析 host / 风格", async () => {
    const r = await testAction(FUNCTION_RULE, "init", { fetchFn: okFetch });
    expect(r.ok).toBe(true);
    expect(r.host).toBe("https://res.example.com");
    expect(r.style).toBe("函数式");
  });

  it("home：真实调用函数式方法并返回数据", async () => {
    const r = await testAction(FUNCTION_RULE, "home", { fetchFn: okFetch });
    expect(r.ok).toBe(true);
    expect(r.mode).toBe("function");
    expect(r.hasData).toBe(true);
  });

  it("search：声明式规则降级为 host+searchUrl 请求", async () => {
    const r = await testAction(DECLARATIVE_RULE, "search", {
      keyword: "测试",
      fetchFn: okFetch,
    });
    expect(r.ok).toBe(true);
    expect(r.mode).toBe("declarative");
    expect(r.url).toContain("res.example.com");
  });

  it("full：init + home + search 全部通过", async () => {
    const out = await testFull(FUNCTION_RULE, { keyword: "测试", fetchFn: okFetch });
    expect(out.ok).toBe(true);
    expect(out.steps.map((s) => s.action)).toEqual(["init", "home", "search"]);
  });

  it("ESM 规则：export default + req 返回 { content } 可正常精测", async () => {
    let gotHeaders: Record<string, string> = {};
    const stub: typeof fetch = async (_input, init) => {
      gotHeaders = (init?.headers ?? {}) as Record<string, string>;
      return okFetch();
    };
    const init = await testAction(ESM_RULE, "init", { fetchFn: stub });
    expect(init.ok).toBe(true);
    expect(init.host).toBe("https://res.example.com");
    const home = await testAction(ESM_RULE, "home", { fetchFn: stub });
    expect(home.ok).toBe(true);
    expect(home.hasData).toBe(true);
    expect(gotHeaders.Referer).toBe("https://res.example.com");
  });

  it("客户端引擎专属规则：降级而不是报语法错误", async () => {
    const engineRule = `const t=y;!function(){const t=y}();import{Crypto as o,_ as W}from"assets://js/lib/cat.js"`;
    const step = await testAction(engineRule, "home", { fetchFn: okFetch });
    expect(step.ok).toBe(true);
    expect(step.mode).toBe("engine-fallback");
    expect(step.error).toBeNull();
    expect(step.result).toContain("assets://");
    const full = await testFull(engineRule, { fetchFn: okFetch });
    expect(full.ok).toBe(true);
  });
});
