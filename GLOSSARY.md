# 术语表

本项目文档、issue、ADR、代码注释统一使用下列术语；避免同义漂移。

## 配置与源

- **站点（Site）**：一条影视资源接入，含接口地址（`api`/库内 `url`）、类型、显示名。站点存在于「源池」，是否进入某个方案由方案成员关系决定。
- **源池**：所有站点的集合，与「方案」正交；站点自身没有启用状态。
- **方案（Profile）**：一份可独立输出的 TVBox 配置，由成员集合 + flags/壁纸/spider 搭配组成，通过唯一 `slug` 对外提供配置地址。
- **方案成员（Profile member）**：站点/直播频道/解析器与方案的关联。站点成员带展示顺序（`sortOrder`），并可按成员携带播放设置覆盖。
- **站点属性（Site attribute）**：站点自身携带的字段（随源走，所有引用它的方案共用），只有 `ext`/`jar`。描述「从哪取、怎么取」。
- **方案级展示/播放覆盖（Profile override）**：方案成员上逐项指定的客户端配置——分类白名单 `categories`、展示风格 `style`、四个展示开关（`searchable`/`quickSearch`/`filterable`/`hide`）与三个播放字段（`playerType`/`playerUrl`/`clickSelector`）。它们是 TVBox 客户端的展示/交互配置，不属于源站能力，因此只在方案层配置；字段为空表示继承默认值（开关 1/1/1/0，其余不限制），不产生覆盖。
- **key**：站点在输出配置 `sites[]` 中的唯一标识，由 hub 生成（`hub_<站点 id>`），不开放自定义。

## 接入与检测

- **接入类型（Site type）**：`0` XML 采集、`1` CMS JSON、`3` 爬虫源、`4` JSON 扩展接口。
- **爬虫类型（Spider type）**：仅 `type=3` 有意义，引擎分类 `js`/`python`/`java`/`http`/`unknown`，按 `api` 形态推断，可手选覆盖。
- **资源站 host**：爬虫规则脚本里解析出的资源站域名（域名[:端口]），用于检测；区别于接口地址。
- **扩展参数（ext）**：透传给爬虫/解析接口的扩展数据，通常为 JSON 字符串或地址。
- **站点 jar（jar）**：Java 爬虫源在站点级指定的 jar 包地址（可带 `;md5;hash` 后缀）；区别于方案级的全局 spider jar。

## 输出

- **单仓配置（Repo config）**：方案输出的 `sites`/`lives`/`parses`/`flags` 等字段集合，由 `buildRepoConfig` 纯函数生成。
- **默认方案（Default profile）**：`slug='default'`，对外固定输出 `/api/config/repo.json` 与 `/api/config/live.txt`。
