# 14: 方案输出端点与鉴权白名单

**What to build:** 每个方案有自己的配置输出：默认方案保持固定地址（`/api/config/repo.json` + `/api/config/live.txt`，电视端零感知）；自定义方案按 slug 输出 `/api/config/p/{slug}.json|.txt`（成员站点/直播/解析器 + 按方案搭配的 flags/wallpaper/spider）；鉴权白名单动态化（`/api/config/p/` 前缀公开 + 现有两精确路径）。方案管理 CRUD（创建/改名/slug 校验/删除）。本票完成后：创建一个自定义方案、勾选成员，用 curl 就能拿到与默认方案不同的配置 JSON。

**Blocked by:** 13

**Status:** ready-for-agent

- [x] 方案 CRUD：slug 规则校验（小写字母/数字/连字符 1~32、保留字 repo/live 禁用、全局唯一）、默认方案不可删
- [x] 自定义方案输出端点（json + txt），内容 = 成员关系 + 该方案的 flags 多选/wallpaper 单选/spider 单选
- [x] 默认方案输出行为与迁移前完全一致（URL、字段、顺序）
- [x] 白名单：`/api/config/p/` 前缀公开；方案管理端点仍受登录保护
- [x] seam 测试：slug 校验矩阵、默认方案 URL 不变、自定义方案输出结构与成员一致性、未授权 401

## Comments

- 2026-12-09 完成。membership.ts 泛化到任意方案（getProfileMembers/setProfileMembers/getProfileFlagValues/setProfileFlagValues），getDefault* 保留为便捷封装（config-versions 与旧测试不动）；成员/更新/删除端点统一经 resolveProfile 寻址（"default" → 默认方案；纯数字 → id 优先；其余 → slug）。
- 输出侧新增 profiles/output.ts 的 renderRepoConfig（默认方案 repo.json 与自定义 /api/config/p/{slug}.json 共用同一渲染：成员站点/解析器按池 id 升序 + 方案 flags/wallpaper/spider 搭配；wallpaper/spider 未设置时不输出 wallpaper 字段、spider 留空）。自定义方案路由 /api/config/p/:file 按后缀 .json|.txt 分发，未知 slug 404。lives 指向方案自己的 txt 地址（默认 /api/config/live.txt，自定义 /api/config/p/{slug}.txt）。
- slug 校验下沉到 shared（validateProfileSlug + PROFILE_SLUG_PATTERN + RESERVED_PROFILE_SLUGS），保留字为 repo/live/default——default 超出票面（repo/live）但必须保留：它是默认方案 slug，且与成员端点 /api/profiles/default/members 冲突。slug 创建后不可改（PUT 带 slug → 400，TVBox 配置地址会失效）。
- PUT /:id 扩展 flags 多选（按池 value 集合 set-replace，池外 value 400）与 wallpaperId/spiderId 单选（null 取消，引用不存在的池条目 400）；池条目本身的管理在票 16。
- flags 按票 14 语义实现"该方案的显式勾选"：未勾选输出 []（不用 DEFAULT_FLAGS 兜底）；默认方案行为不变（迁移种子已勾选 youku/qq/iqiyi/m3u8，输出与升级前一致）。
- 测试：新增 test/profiles.test.ts 12 用例（slug 矩阵、默认方案 URL/结构不变、成员一致性、txt 输出与 lives 指向、wallpaper/spider 设置与置 null、未知 slug 404、无 cookie 公开访问、default/id 双寻址等价）；全量 seam 91/91、E2E 14/14。
- 调试记录：① 测试初跑 7 个失败全因 @tvbox-hub/shared 未重建（server 解析 dist 产物）——改 shared 后先 pnpm build shared；② PUT/DELETE 起初只收数字 id，测试用 slug 寻址 400——统一改走 resolveProfile。
