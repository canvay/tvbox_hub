# 术语表

本项目文档、issue、ADR、代码注释统一使用下列术语；避免同义漂移。

## 站点与接口

- **真实站点（Site）**：互联网上的一个影视资源站，以 `host`（域名[:端口]，小写）为唯一身份；`name` 全局唯一并直接作为 TVBox 站点列表的展示名。持有健康状态与检测记录，并可指定一个默认接口。一个真实站点可下挂多个站点接口。
- **站点接口（Site interface）**：一条具体接入（库内 `sites` 表），含接口地址 `url`、接入类型、展示名 `name`、`ext`/`jar` 与可选的 `siteId`。接口自身没有健康状态、不参与检测；是否进入某个方案由方案成员关系决定。
- **默认接口（Default interface）**：代表真实站点的接口。站点有多个接口时必须设置一个；未设置时取创建最早的接口，删除后自动回退。方案「按站点添加」时取该接口。
- **源池**：所有站点接口的集合，与「方案」正交。
- **host 解析**：js/python 脚本型爬虫从规则脚本解析 `host`；CMS JSON 等其他类型从接口 `url` 提取域名[:端口]。导入或保存接口时按 host 命中站点即关联，未命中保持未关联，不自动建站。

## 方案与输出

- **方案（Profile）**：一份可独立输出的 TVBox 配置，由成员集合 + flags/壁纸/spider 搭配组成，通过唯一 `slug` 对外提供配置地址。
- **方案成员（Profile member）**：站点接口/直播频道/解析器与方案的关联。同一真实站点最多只能有一个接口进入同一方案；成员接口带展示顺序（`sortOrder`），并可按成员携带播放/展示覆盖。
- **站点属性（Site attribute）**：站点接口自身携带的字段（`ext`/`jar`），随接口走，所有引用它的方案共用，描述「从哪取、怎么取」。
- **方案级展示/播放覆盖（Profile override）**：方案成员上逐项指定的客户端配置——分类白名单 `categories`、展示风格 `style`、四个展示开关（`searchable`/`quickSearch`/`filterable`/`hide`）与三个播放字段（`playerType`/`playerUrl`/`clickSelector`）。字段为空表示继承默认值（开关 1/1/1/0，其余不限制），不产生覆盖。
- **展示名**：方案编辑器与生成的 `sites[].name` 中，接口有关联站点时取站点 `name`，未关联时取接口自身 `name`。
- **key**：接口在输出配置 `sites[]` 中的唯一标识，由 hub 生成（`hub_<接口 id>`），不开放自定义。

## 接入与检测

- **接入类型（Site type）**：接口的类型 `0` XML 采集、`1` CMS JSON、`3` 爬虫源、`4` JSON 扩展接口。
- **爬虫类型（Spider type）**：仅 `type=3` 有意义，引擎分类 `js`/`python`/`java`/`http`/`unknown`，按 `api` 形态推断，可手选覆盖。
- **扩展参数（ext）**：透传给爬虫/解析接口的扩展数据，通常为 JSON 字符串或地址。
- **站点 jar（jar）**：Java 爬虫源在接口级指定的 jar 包地址（可带 `;md5;hash` 后缀）；区别于方案级的全局 spider jar。
- **站点检测**：只对真实站点进行，探测其 `host` 连通性（不看状态码与响应内容）；支持手动、批量、全部与服务端定时触发。结果写入站点健康状态与检测记录。

## 输出

- **单仓配置（Repo config）**：方案输出的 `sites`/`lives`/`parses`/`flags` 等字段集合，由 `buildRepoConfig` 纯函数生成。
- **默认方案（Default profile）**：`slug='default'`，对外固定输出 `/api/config/repo.json` 与 `/api/config/live.txt`。
