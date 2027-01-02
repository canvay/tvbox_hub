/**
 * 手写的 OpenAPI 3.1 规范：描述 TVBox Hub 服务端的全部 HTTP 端点。
 * 供 Scalar API 文档页（/docs）渲染与人工查阅。
 *
 * 维护约定：
 * - 路径参数使用 OpenAPI 的 `{name}` 形式（Hono 源码中写作 `:name`）。
 * - 字段名与 `packages/shared` 的传输类型保持一致（camelCase）。
 * - 枚举值直接引用 shared 中的常量，避免两处漂移。
 */
import {
  EXTERNAL_CHECK_STATUSES,
  LISTING_STATUSES,
  PARSE_TYPES,
  PROFILE_SLUG_PATTERN,
  SITE_TYPES,
  SOURCE_REF_TYPES,
  SPIDER_TYPES,
} from "@tvbox-hub/shared";

/** 最小 OpenAPI 文档类型：避免 TS 对超大对象做深度字面量推断 */
export interface OpenApiDocument {
  openapi: string;
  info: { title: string; version: string; description?: string };
  servers?: Array<{ url: string; description?: string }>;
  tags?: Array<{ name: string; description?: string }>;
  security?: Array<Record<string, string[]>>;
  components?: Record<string, unknown>;
  paths: Record<string, Record<string, unknown>>;
}

const errorResponse = { $ref: "#/components/schemas/Error" };

/* 来源与上架状态（#184）：读取形态与写入形态分开，多个实体共用 */
const dataSource = { $ref: "#/components/schemas/DataSource" };
const dataSourceInput = {
  $ref: "#/components/schemas/DataSourceInput",
  description: "来源；新建时省略记为手动添加，编辑时省略保持不变",
};
const listingStatus = {
  type: "string",
  enum: [...LISTING_STATUSES],
  description: "上架 / 下架状态：listed 上架、unlisted 下架；存量与新建默认下架",
};
const listingStatusQueryParam = {
  name: "listingStatus",
  in: "query",
  required: false,
  schema: listingStatus,
  description: "按上架状态筛选：listed 上架、unlisted 下架",
};
const listingBatchRequestBody = {
  required: true,
  content: {
    "application/json": {
      schema: {
        type: "object",
        required: ["ids", "listingStatus"],
        properties: {
          ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
          listingStatus,
        },
      },
    },
  },
};

export const openapiSpec: OpenApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "TVBox Hub API",
    version: "1.0.0",
    description:
      "家庭自用的 TVBox 配置维护中枢：维护站点、直播源、解析器与多套配置方案，并输出 TVBox 客户端可直接消费的配置地址。除标注为公开的端点外，均需登录会话（Cookie）。",
  },
  servers: [{ url: "/", description: "同源部署" }],
  tags: [
    { name: "认证", description: "登录、会话查询、退出与登录页提示状态（基于 Cookie 会话）。" },
    { name: "账号设置", description: "后台管理员账号密码的查看与修改。" },
    { name: "系统", description: "服务健康检查。" },
    { name: "站点", description: "影视源站点的增删改查、文本标签、检测与配置导入。" },
    { name: "直播源", description: "直播分组、频道与 TXT 导入导出。" },
    { name: "解析器", description: "TVBox 解析器池的维护。" },
    { name: "配置方案", description: "多套配置方案、成员集合与设置项搭配。" },
    { name: "设置项池", description: "flags、壁纸、spider jar 三类共享设置项池。" },
    { name: "配置版本", description: "默认方案配置快照的生成、查看与回滚。" },
    { name: "外部配置源", description: "外部 TVBox 配置地址收藏与地址级检测。" },
    { name: "站点检测", description: "不依赖站点 id 的批量探测。" },
    { name: "配置输出", description: "TVBox 客户端直接消费的公开配置输出。" },
  ],
  security: [{ cookieAuth: [] }],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "tvbox_hub_session",
        description: "登录成功后由服务端写入的 HttpOnly 会话 Cookie。",
      },
    },
    schemas: {
      /* ------------------------------ 通用 ------------------------------ */
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: { type: "string", description: "中文错误信息" },
        },
        example: { error: "站点不存在" },
      },
      OkResponse: {
        type: "object",
        required: ["ok"],
        properties: {
          ok: { type: "boolean", description: "操作是否成功" },
        },
        example: { ok: true },
      },

      /* ------------------------- 来源与上架状态 ------------------------- */
      DataSource: {
        type: ["object", "null"],
        description:
          "来源：数据的取得身份。null 表示存量数据没有来源记录（界面显示「—」，不视为手动添加）。",
        required: ["kind", "ref", "name"],
        properties: {
          kind: {
            type: "string",
            enum: ["manual", "import"],
            description: "manual 管理员手动添加；import 从外部源解析导入",
          },
          ref: {
            type: ["string", "null"],
            description:
              "导入来源的外部源标识（external-config:<id> 或 external-live-source:<id>）；手动添加或没有对应外部源时为 null",
          },
          name: {
            type: ["string", "null"],
            description: "外部源展示名在导入或修改当时的快照；手动添加或没有对应外部源时为 null",
          },
        },
        example: { kind: "import", ref: "external-config:3", name: "聚合配置" },
      },
      DataSourceInput: {
        description:
          '来源的写入形态：null 清空来源；"manual" 记为手动添加；{ type, id } 记为从该外部源导入（外部源必须存在）。',
        oneOf: [
          { type: "null" },
          { type: "string", enum: ["manual"] },
          {
            type: "object",
            required: ["type", "id"],
            properties: {
              type: { type: "string", enum: [...SOURCE_REF_TYPES] },
              id: { type: "integer", minimum: 1 },
            },
          },
        ],
      },

      /* ------------------------------ 系统 ------------------------------ */
      PingResponse: {
        type: "object",
        required: ["status", "serverTime"],
        properties: {
          status: { type: "string", enum: ["ok"], description: "固定为 ok" },
          serverTime: {
            type: "string",
            format: "date-time",
            description: "服务端当前时间（ISO 8601）",
          },
        },
        example: { status: "ok", serverTime: "2026-01-01T00:00:00.000Z" },
      },

      /* ------------------------------ 站点 ------------------------------ */
      LastCheckInfo: {
        type: "object",
        required: ["ok", "latencyMs", "reason", "checkedAt"],
        properties: {
          ok: { type: "boolean", description: "最近一次探测是否成功" },
          latencyMs: { type: ["integer", "null"], description: "耗时（毫秒）；无记录时可为 null" },
          reason: { type: ["string", "null"], description: "失败原因" },
          checkedAt: { type: "string", format: "date-time", description: "探测时间（ISO 8601）" },
        },
      },
      Site: {
        type: "object",
        required: [
          "id",
          "name",
          "type",
          "url",
          "remark",
          "ext",
          "jarId",
          "spiderType",
          "source",
          "listingStatus",
          "createdAt",
          "updatedAt",
        ],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 100, description: "站点名称（1~100 字）" },
          type: {
            type: "integer",
            enum: [...SITE_TYPES],
            description: "站点接入类型：0 XML / 1 CMS JSON / 3 爬虫 / 4 JSON 扩展",
          },
          url: {
            type: "string",
            format: "uri",
            description:
              "采集接口地址（http(s):// 开头；type=3 爬虫源允许 csp_ 类名或 .js/.py 路径）",
          },
          remark: { type: ["string", "null"], maxLength: 500, description: "备注" },
          ext: {
            type: ["string", "null"],
            maxLength: 2000,
            description: "扩展参数：透传给爬虫/解析接口的 JSON 字符串或地址",
          },
          jarId: {
            type: ["integer", "null"],
            minimum: 1,
            description: "绑定的 Jar 包 id；Java 站点接口必须绑定一个 Jar 包",
          },
          spiderType: {
            type: ["string", "null"],
            enum: [...SPIDER_TYPES, null],
            description:
              "type=3 爬虫源引擎：js(.js) / python(.py) / java(csp_) / http(/spider/) / unknown；非爬虫源为 null",
          },
          host: {
            type: ["string", "null"],
            maxLength: 500,
            description: "js 爬虫源从规则脚本解析出的资源站地址；null 表示未解析或 jar 类型",
          },
          source: dataSource,
          listingStatus,
          createdAt: { type: "string", format: "date-time", description: "添加时间" },
          updatedAt: { type: "string", format: "date-time", description: "更新时间" },
        },
      },
      HealthCheckRecord: {
        type: "object",
        required: ["id", "ok", "latencyMs", "reason", "checkedAt"],
        properties: {
          id: { type: "integer", minimum: 1 },
          ok: { type: "boolean", description: "本次探测是否成功" },
          latencyMs: { type: ["integer", "null"], description: "耗时（毫秒）" },
          reason: { type: ["string", "null"], description: "失败原因" },
          checkedAt: { type: "string", format: "date-time", description: "探测时间（ISO 8601）" },
        },
      },

      /* ------------------------------ 直播源 ------------------------------ */
      LiveLine: {
        type: "object",
        required: ["url"],
        properties: {
          url: { type: "string", format: "uri", description: "http(s) 播放地址" },
          name: { type: "string", description: "可选线路名，TXT 中写作「地址$线路名」" },
        },
        example: { url: "https://example.com/cctv1-hd.m3u8", name: "高清" },
      },
      LiveChannel: {
        type: "object",
        required: ["id", "name", "urls", "source", "listingStatus", "createdAt", "updatedAt"],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 50, description: "频道名称（1~50 字）" },
          urls: {
            type: "array",
            items: { $ref: "#/components/schemas/LiveLine" },
            minItems: 1,
            description: "多路容错播放线路",
          },
          source: dataSource,
          listingStatus,
          createdAt: { type: "string", format: "date-time", description: "添加时间" },
          updatedAt: { type: "string", format: "date-time", description: "更新时间" },
        },
        example: {
          id: 1,
          name: "CCTV-1",
          urls: [{ url: "https://example.com/cctv1.m3u8", name: "高清" }],
        },
      },
      LiveGroup: {
        type: "object",
        required: ["id", "name", "channels", "source", "listingStatus", "createdAt", "updatedAt"],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 50, description: "分组名称" },
          password: { type: "string", description: "可选分组密码，TXT 中写作「组名_密码」" },
          channels: { type: "array", items: { $ref: "#/components/schemas/LiveChannel" } },
          source: dataSource,
          listingStatus,
          createdAt: { type: "string", format: "date-time", description: "添加时间" },
          updatedAt: { type: "string", format: "date-time", description: "更新时间" },
        },
      },

      /* ------------------------------ 解析器 ------------------------------ */
      Parse: {
        type: "object",
        required: ["id", "name", "type", "url", "createdAt", "updatedAt"],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 50, description: "解析器名称（1~50 字）" },
          type: {
            type: "integer",
            enum: [...PARSE_TYPES],
            description: "解析器类型：0 Url / 1 Json / 2 聚合 / 3 嗅探 / 4 Json 扩展嗅探",
          },
          url: {
            type: "string",
            maxLength: 200,
            description: "解析地址；type 2 可为 Serial/Demo 等特殊值",
          },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },

      /* ------------------------------ 配置方案 ------------------------------ */
      Profile: {
        type: "object",
        required: ["id", "name", "slug", "wallpaperId", "spiderId"],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 50, description: "方案名称（1~50 字）" },
          slug: {
            type: "string",
            pattern: PROFILE_SLUG_PATTERN.source,
            description:
              "输出地址命名（1~32 位小写字母/数字/连字符）；创建后不可修改；保留字 repo/live/default",
          },
          wallpaperId: {
            type: ["integer", "null"],
            minimum: 1,
            description: "单选壁纸 id；null 表示不设置",
          },
          spiderId: {
            type: ["integer", "null"],
            minimum: 1,
            description: "单选 spider jar id；null 表示不设置",
          },
        },
        example: {
          id: 2,
          name: "客厅方案",
          slug: "living-room",
          wallpaperId: null,
          spiderId: null,
        },
      },
      ProfileWithFlags: {
        type: "object",
        required: ["id", "name", "slug", "wallpaperId", "spiderId", "flagValues"],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 50 },
          slug: { type: "string", pattern: PROFILE_SLUG_PATTERN.source },
          wallpaperId: { type: ["integer", "null"], minimum: 1 },
          spiderId: { type: ["integer", "null"], minimum: 1 },
          flagValues: {
            type: "array",
            items: { type: "string" },
            description: "按池 id 顺序排列的已选 flags",
          },
        },
      },
      SiteMemberOverride: {
        type: "object",
        required: ["siteId"],
        properties: {
          siteId: { type: "integer", minimum: 1, description: "成员站点 id" },
          searchable: {
            type: ["integer", "null"],
            enum: [0, 1, null],
            description: "是否参与全局搜索；null/省略 = 默认 1",
          },
          quickSearch: {
            type: ["integer", "null"],
            enum: [0, 1, null],
            description: "是否支持快速搜索；null/省略 = 默认 1",
          },
          filterable: {
            type: ["integer", "null"],
            enum: [0, 1, null],
            description: "是否支持分类筛选；null/省略 = 默认 1",
          },
          hide: {
            type: ["integer", "null"],
            enum: [0, 1, null],
            description: "是否在多站点列表隐藏；null/省略 = 默认 0",
          },
          categories: {
            type: ["array", "null"],
            items: { type: "string", maxLength: 30 },
            maxItems: 20,
            description: "分类白名单及重排序；null/省略 = 不限制",
          },
          style: {
            type: ["string", "null"],
            maxLength: 100,
            description: "展示风格偏好；null/省略 = 不设置",
          },
          playerType: {
            type: ["integer", "null"],
            enum: [-1, 0, 1, 2, 10, null],
            description: "播放内核覆盖；null/省略 = 继承默认",
          },
          playerUrl: {
            type: ["string", "null"],
            maxLength: 500,
            description: "自定义解析地址覆盖",
          },
          clickSelector: {
            type: ["string", "null"],
            maxLength: 500,
            description: "网页嗅探点击选择器覆盖",
          },
        },
      },
      ProfileLiveMember: {
        type: "object",
        required: ["kind", "id"],
        properties: {
          kind: {
            type: "string",
            enum: ["group", "external", "subscription"],
            description: "频道组 / 外部直播源 / 直播订阅",
          },
          id: { type: "integer", minimum: 1, description: "被引实体 id" },
          form: {
            type: "string",
            enum: ["builtin", "external"],
            description: "仅订阅有意义；内置展开或外链地址，缺省 external",
          },
        },
      },
      ProfileMembers: {
        type: "object",
        required: ["siteIds", "parseIds", "liveMembers"],
        properties: {
          siteIds: {
            type: "array",
            items: { type: "integer", minimum: 1 },
            description: "成员站点 id，数组顺序即 TVBox 中的展示顺序（越小越靠前）",
          },
          parseIds: {
            type: "array",
            items: { type: "integer", minimum: 1 },
            description: "成员解析器 id 集合",
          },
          liveMembers: {
            type: "array",
            items: { $ref: "#/components/schemas/ProfileLiveMember" },
            description: "统一直播成员，数组顺序即 lives 与 live.txt 的输出顺序",
          },
          siteOverrides: {
            type: "array",
            items: { $ref: "#/components/schemas/SiteMemberOverride" },
            description: "站点展示/播放覆盖（仅列出的站点有覆盖）",
          },
        },
        example: {
          siteIds: [1, 2],
          parseIds: [1, 3],
          liveMembers: [
            { kind: "group", id: 1 },
            { kind: "subscription", id: 2, form: "external" },
          ],
          siteOverrides: [{ siteId: 2, playerType: 1 }],
        },
      },
      ProfileMembersWithFlags: {
        type: "object",
        required: ["siteIds", "parseIds", "liveMembers", "flagValues"],
        properties: {
          siteIds: {
            type: "array",
            items: { type: "integer", minimum: 1 },
            description: "成员站点 id，数组顺序即 TVBox 中的展示顺序",
          },
          parseIds: { type: "array", items: { type: "integer", minimum: 1 } },
          liveMembers: { type: "array", items: { $ref: "#/components/schemas/ProfileLiveMember" } },
          siteOverrides: {
            type: "array",
            items: { $ref: "#/components/schemas/SiteMemberOverride" },
          },
          flagValues: {
            type: "array",
            items: { type: "string" },
            description: "该方案已选的 flags（只读附带）",
          },
        },
      },
      ProfilePoolOptionsResponse: {
        type: "object",
        required: ["flagValues", "wallpapers", "spiderJars"],
        properties: {
          flagValues: {
            type: "array",
            items: { type: "string" },
            description: "flags 池中全部 value",
          },
          wallpapers: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "name", "url"],
              properties: {
                id: { type: "integer", minimum: 1 },
                name: { type: "string" },
                url: { type: "string", format: "uri" },
              },
            },
          },
          spiderJars: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "name", "url"],
              properties: {
                id: { type: "integer", minimum: 1 },
                name: { type: "string" },
                url: { type: "string", format: "uri" },
              },
            },
          },
        },
      },

      /* ------------------------------ 设置项池 ------------------------------ */
      PoolReference: {
        type: "object",
        required: ["id", "name"],
        properties: {
          id: { type: "integer", minimum: 1, description: "引用方案的 id" },
          name: { type: "string", description: "引用方案的名称" },
        },
      },
      Flag: {
        type: "object",
        required: ["id", "value", "profiles"],
        properties: {
          id: { type: "integer", minimum: 1 },
          value: {
            type: "string",
            maxLength: 50,
            description: "flag 值（不含空白字符，全局唯一）",
          },
          profiles: {
            type: "array",
            items: { $ref: "#/components/schemas/PoolReference" },
            description: "引用该 flag 的方案",
          },
        },
      },
      Wallpaper: {
        type: "object",
        required: ["id", "name", "url", "profiles"],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 50, description: "壁纸名称" },
          url: {
            type: "string",
            format: "uri",
            maxLength: 500,
            description: "壁纸地址（http(s)://）",
          },
          profiles: {
            type: "array",
            items: { $ref: "#/components/schemas/PoolReference" },
            description: "引用该壁纸的方案",
          },
        },
      },
      SpiderJar: {
        type: "object",
        required: [
          "id",
          "name",
          "url",
          "md5",
          "interfaceCount",
          "healthStatus",
          "lastCheck",
          "profiles",
        ],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 50, description: "Spider 名称" },
          url: {
            type: "string",
            format: "uri",
            maxLength: 500,
            description: "Spider jar 地址（http(s)://）",
          },
          md5: { type: ["string", "null"], description: "从地址后缀拆出的 md5；无有效值时为 null" },
          interfaceCount: {
            type: "integer",
            minimum: 0,
            description: "绑定该 Jar 包的 Java 站点接口数",
          },
          healthStatus: {
            type: "string",
            enum: ["unknown", "ok", "failed"],
            description: "爬虫包地址健康状态：unknown / ok / failed",
          },
          lastCheck: {
            oneOf: [{ $ref: "#/components/schemas/LastCheckInfo" }, { type: "null" }],
            description: "最近一次检测结果；从未检测为 null",
          },
          profiles: {
            type: "array",
            items: { $ref: "#/components/schemas/PoolReference" },
            description: "引用该 spider jar 的方案",
          },
        },
      },
      SettingsPoolsResponse: {
        type: "object",
        required: ["flags", "wallpapers", "spiderJars"],
        properties: {
          flags: { type: "array", items: { $ref: "#/components/schemas/Flag" } },
          wallpapers: { type: "array", items: { $ref: "#/components/schemas/Wallpaper" } },
          spiderJars: { type: "array", items: { $ref: "#/components/schemas/SpiderJar" } },
        },
      },

      /* ------------------------------ 配置版本 ------------------------------ */
      ConfigVersionSummary: {
        type: "object",
        required: ["id", "createdAt", "siteCount"],
        properties: {
          id: { type: "integer", minimum: 1 },
          createdAt: {
            type: "string",
            format: "date-time",
            description: "快照创建时间（ISO 8601）",
          },
          siteCount: { type: "integer", minimum: 0, description: "快照中默认方案的成员站点数" },
        },
      },
      ConfigVersionDetail: {
        type: "object",
        required: ["id", "createdAt", "siteCount", "config"],
        properties: {
          id: { type: "integer", minimum: 1 },
          createdAt: { type: "string", format: "date-time" },
          siteCount: { type: "integer", minimum: 0 },
          config: { $ref: "#/components/schemas/TvboxRepoConfig" },
        },
      },

      /* ------------------------------ 外部配置源 ------------------------------ */
      ExternalConfig: {
        type: "object",
        required: [
          "id",
          "name",
          "url",
          "remark",
          "lastCheckStatus",
          "lastCheckSiteCount",
          "lastCheckReason",
          "lastCheckedAt",
          "lastCheckLatencyMs",
          "hasConfigJson",
          "lastFetchVia",
          "lastFetchedAt",
          "createdAt",
          "updatedAt",
        ],
        properties: {
          id: { type: "integer", minimum: 1 },
          name: { type: "string", maxLength: 50, description: "名称（1~50 字）" },
          url: {
            type: "string",
            format: "uri",
            maxLength: 500,
            description: "TVBox 配置地址（http(s)://）",
          },
          remark: { type: ["string", "null"], maxLength: 200, description: "备注" },
          lastCheckStatus: {
            type: "string",
            enum: [...EXTERNAL_CHECK_STATUSES],
            description: "最近一次地址级检测状态：unknown / ok / fail",
          },
          lastCheckSiteCount: {
            type: ["integer", "null"],
            minimum: 0,
            description: "成功时解析出的站点数；失败或未测为 null",
          },
          lastCheckReason: {
            type: ["string", "null"],
            description: "失败原因摘要（截断至 200 字）",
          },
          lastCheckedAt: {
            type: ["string", "null"],
            format: "date-time",
            description: "最近一次检测时间；从未检测为 null",
          },
          lastCheckLatencyMs: {
            type: ["integer", "null"],
            minimum: 0,
            description:
              "最近一次检测的响应耗时（毫秒，从发起抓取到解析完成；失败路径也记）；从未检测为 null",
          },
          hasConfigJson: { type: "boolean", description: "是否已有拉取的配置原文快照" },
          lastFetchVia: {
            type: ["string", "null"],
            description: "最近一次拉取来源（直连 / 镜像名）",
          },
          lastFetchedAt: {
            type: ["string", "null"],
            format: "date-time",
            description: "最近一次拉取时间；从未拉取为 null",
          },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },

      /* ------------------------------ TVBox 单仓配置 ------------------------------ */
      TvboxSite: {
        type: "object",
        required: ["key", "name", "type", "api"],
        properties: {
          key: { type: "string", description: "由站点 id 生成，形如 hub_1" },
          name: { type: "string" },
          type: { type: "integer", enum: [...SITE_TYPES] },
          api: { type: "string", description: "采集接口地址" },
          searchable: { type: "integer", enum: [0, 1] },
          quickSearch: { type: "integer", enum: [0, 1] },
          filterable: { type: "integer", enum: [0, 1] },
          hide: {
            type: "integer",
            enum: [0, 1],
            description: "在多站点选择列表中隐藏（仅值为 1 时输出）",
          },
          ext: { type: "string", description: "扩展参数" },
          jar: { type: "string", description: "站点级 jar 包地址" },
          categories: {
            type: "array",
            items: { type: "string" },
            description: "分类白名单及重排序",
          },
          style: { type: "string", description: "展示风格偏好" },
          playerUrl: { type: "string", description: "方案级自定义解析地址覆盖" },
          playerType: {
            type: "integer",
            enum: [-1, 0, 1, 2, 10],
            description: "方案级播放内核覆盖",
          },
          clickSelector: { type: "string", description: "方案级网页嗅探点击选择器覆盖" },
        },
      },
      TvboxLive: {
        type: "object",
        required: ["name", "type", "url"],
        properties: {
          name: { type: "string" },
          type: { type: "integer" },
          url: { type: "string" },
          epg: { type: "string" },
        },
      },
      TvboxParse: {
        type: "object",
        required: ["name", "type", "url"],
        properties: {
          name: { type: "string" },
          type: { type: "integer", enum: [...PARSE_TYPES] },
          url: { type: "string" },
        },
      },
      TvboxRepoConfig: {
        type: "object",
        required: ["spider", "sites", "lives", "parses", "rules", "flags"],
        properties: {
          spider: { type: "string", description: "spider jar 地址；未设置时为空字符串" },
          wallpaper: { type: "string", description: "壁纸地址；未设置时不输出该字段" },
          sites: { type: "array", items: { $ref: "#/components/schemas/TvboxSite" } },
          lives: { type: "array", items: { $ref: "#/components/schemas/TvboxLive" } },
          parses: { type: "array", items: { $ref: "#/components/schemas/TvboxParse" } },
          rules: { type: "array", items: {}, description: "保留字段，当前恒为空数组" },
          flags: { type: "array", items: { type: "string" }, description: "方案搭配的 flags" },
        },
      },

      /* ------------------------------ 请求体 ------------------------------ */
      LoginRequest: {
        type: "object",
        required: ["username", "password"],
        properties: {
          username: { type: "string", description: "管理员用户名" },
          password: { type: "string", format: "password", description: "管理员密码" },
        },
        example: { username: "admin", password: "your-password" },
      },
      SiteInput: {
        type: "object",
        required: ["name", "type", "url"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100, description: "站点名称" },
          type: { type: "integer", enum: [...SITE_TYPES], description: "站点接入类型" },
          url: {
            type: "string",
            format: "uri",
            description:
              "采集接口地址（http(s):// 开头；type=3 爬虫源允许 csp_ 类名或 .js/.py 路径）",
          },
          remark: {
            type: ["string", "null"],
            maxLength: 500,
            description: "备注；可省略或传 null",
          },
          ext: { type: ["string", "null"], maxLength: 2000, description: "扩展参数" },
          jarId: {
            type: ["integer", "null"],
            minimum: 1,
            description: "绑定的 Jar 包 id；null 表示解除绑定",
          },
          spiderType: {
            type: ["string", "null"],
            enum: [...SPIDER_TYPES, null],
            description: "type=3 爬虫类型；省略则按 url 自动推断，显式传值（含 null）为手动覆盖",
          },
          source: dataSourceInput,
        },
        example: {
          name: "示例站点",
          type: 1,
          url: "https://example.com/api.php/provide/vod/",
          remark: "自建 CMS",
          ext: '{"flag":"ad"}',
          spiderType: null,
        },
      },
      SiteUpdateInput: {
        type: "object",
        description: "部分更新：仅提供的字段生效（至少提供一个字段）",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100 },
          type: { type: "integer", enum: [...SITE_TYPES] },
          url: { type: "string", format: "uri" },
          remark: { type: ["string", "null"], maxLength: 500 },
          ext: { type: ["string", "null"], maxLength: 2000 },
          jarId: { type: ["integer", "null"], minimum: 1 },
          spiderType: {
            type: ["string", "null"],
            enum: [...SPIDER_TYPES, null],
            description: "手动覆盖爬虫类型；URL 变化后按新地址重新推断",
          },
          source: dataSourceInput,
          listingStatus,
        },
        example: { name: "改名后的站点", remark: "新备注" },
      },
      SiteImportRequest: {
        type: "object",
        description:
          "至少选择一条站点/直播/解析器/spider jar 条目。站点接口按地址判重，地址一致直接跳过；按目标站 host 关联资源站点，host 不存在则以该 host 为身份与展示名新建。解析器/spider jar 条目可带 overwrite 覆盖同名地址。本次导入新建的站点、站点接口、频道组、频道与外部直播源都把来源记为 source 指向的外部数据源；命中已有条目时不改动其来源。",
        required: ["source"],
        properties: {
          source: {
            type: "object",
            required: ["type", "id"],
            description: "来源外部数据源：导入必须可追溯到来源",
            properties: {
              type: { type: "string", enum: ["external-config"] },
              id: { type: "integer", minimum: 1 },
            },
          },
          sites: {
            type: "array",
            items: {
              type: "object",
              required: ["name", "type", "api"],
              properties: {
                name: { type: "string" },
                type: { type: "integer", enum: [...SITE_TYPES] },
                api: { type: "string", description: "接口地址（匹配键）" },
                ext: { type: "string" },
                jar: { type: "string", description: "站点自有 jar 地址" },
                host: {
                  type: ["string", "null"],
                  description: "目标资源站 host（不存在时自动建站）",
                },
              },
            },
          },
          lives: {
            type: "array",
            items: {
              type: "object",
              required: ["name", "url"],
              properties: {
                name: { type: "string", maxLength: 50, description: "直播分组名（同名分组复用）" },
                url: { type: "string", maxLength: 500, description: "直播源地址" },
              },
            },
          },
          parses: {
            type: "array",
            items: {
              type: "object",
              required: ["name", "type", "url"],
              properties: {
                name: { type: "string" },
                type: { type: "integer", enum: [...PARSE_TYPES] },
                url: { type: "string", maxLength: 500 },
                overwrite: { type: "boolean", description: "地址已存在时是否覆盖更新名称与类型" },
              },
            },
          },
          spiders: {
            type: "array",
            description: "spider jar 条目（票 25）：落到 Spider Jar 池",
            items: {
              type: "object",
              required: ["name", "url"],
              properties: {
                name: { type: "string", description: "名称（解析时从 URL 文件名派生）" },
                url: {
                  type: "string",
                  maxLength: 500,
                  description: "jar 地址，可带 ;md5;hash 后缀（匹配键）",
                },
                overwrite: { type: "boolean", description: "地址已存在时是否覆盖更新名称" },
              },
            },
          },
        },
        example: {
          source: { type: "external-config", id: 3 },
          sites: [
            {
              name: "示例站点",
              type: 1,
              api: "https://example.com/api.php/provide/vod/",
              host: "example.com",
            },
          ],
          lives: [{ name: "直播", url: "https://example.com/live.txt" }],
          parses: [{ name: "示例解析", type: 0, url: "https://example.com/parse?url=" }],
          spiders: [{ name: "spider.jar", url: "https://example.com/spider.jar;md5;abc123" }],
        },
      },
      SiteCheckResultItem: {
        type: "object",
        required: ["siteId", "name", "ok", "latencyMs", "reason"],
        properties: {
          siteId: { type: "integer", minimum: 1 },
          name: { type: "string" },
          ok: { type: "boolean", description: "探测是否成功；type 3 爬虫源为 false 并附原因" },
          latencyMs: { type: "integer", minimum: 0, description: "耗时（毫秒）" },
          reason: { type: ["string", "null"], description: "失败原因" },
        },
      },
      LiveGroupInput: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50, description: "分组名称" },
          password: { type: "string", description: "可选分组密码" },
          source: dataSourceInput,
        },
        example: { name: "央视" },
      },
      LiveGroupUpdateInput: {
        type: "object",
        description: "部分更新：仅提供的字段生效，至少提供一个字段",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50, description: "分组名称" },
          password: { type: "string", description: "可选分组密码" },
          source: dataSourceInput,
          listingStatus,
        },
      },
      LiveChannelInput: {
        type: "object",
        required: ["name", "urls"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50, description: "频道名称" },
          urls: {
            type: "array",
            minItems: 1,
            items: {
              oneOf: [{ type: "string", format: "uri" }, { $ref: "#/components/schemas/LiveLine" }],
            },
            description: "至少一条播放线路；兼容传入裸地址字符串",
          },
          source: dataSourceInput,
        },
        example: { name: "CCTV-1", urls: [{ url: "https://example.com/cctv1.m3u8" }] },
      },
      LiveChannelUpdateInput: {
        type: "object",
        description: "部分更新：可只改名称或只改线路；频道归属用 /channels/{id}/groups 单独维护",
        properties: {
          name: {
            type: "string",
            minLength: 1,
            maxLength: 50,
            description: "频道名全局唯一，重名会被拒绝",
          },
          urls: {
            type: "array",
            minItems: 1,
            items: {
              oneOf: [{ type: "string", format: "uri" }, { $ref: "#/components/schemas/LiveLine" }],
            },
          },
          source: dataSourceInput,
          listingStatus,
        },
        example: { urls: [{ url: "https://example.com/cctv1-hd.m3u8", name: "高清" }] },
      },
      LiveChannelGroupsRequest: {
        type: "object",
        required: ["groupIds"],
        properties: {
          groupIds: {
            type: "array",
            description: "要归属的频道组 id 列表（不重复正整数）；空数组表示零组频道；整体替换",
            items: { type: "integer", minimum: 1 },
            uniqueItems: true,
          },
        },
        example: { groupIds: [1, 2] },
      },
      LiveChannelOrderRequest: {
        type: "object",
        required: ["channelIds"],
        properties: {
          channelIds: {
            type: "array",
            description: "该分组当前全部频道 id，按新的展示顺序排列（不重复）",
            items: { type: "integer", minimum: 1 },
            uniqueItems: true,
          },
        },
        example: { channelIds: [2, 1] },
      },
      LiveTxtImportRequest: {
        type: "object",
        required: ["text"],
        properties: {
          text: {
            type: "string",
            description:
              "直播源 TXT 内容（分组行形如「分组名,#genre#」，频道行形如「频道名,url1#url2」）",
          },
        },
        example: { text: "央视,#genre#\nCCTV-1,https://example.com/cctv1.m3u8" },
      },
      ParseInput: {
        type: "object",
        required: ["name", "type", "url"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50 },
          type: { type: "integer", enum: [...PARSE_TYPES] },
          url: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "解析地址（type 2 可为特殊值）",
          },
        },
        example: { name: "示例解析", type: 0, url: "https://example.com/parse?url=" },
      },
      ParseUpdateInput: {
        type: "object",
        description: "部分更新：仅提供的字段生效",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50 },
          type: { type: "integer", enum: [...PARSE_TYPES] },
          url: { type: "string", minLength: 1, maxLength: 200 },
        },
        example: { name: "改名后的解析" },
      },
      ProfileCreateInput: {
        type: "object",
        required: ["name", "slug"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50 },
          slug: {
            type: "string",
            pattern: PROFILE_SLUG_PATTERN.source,
            description: "1~32 位小写字母/数字/连字符；不可使用保留字 repo/live/default",
          },
        },
        example: { name: "客厅方案", slug: "living-room" },
      },
      ProfileUpdateInput: {
        type: "object",
        description:
          "部分更新：name / flags 多选 / wallpaper 与 spider 单选；slug 不可修改。flagValues 为整体替换，且必须是池中已存在的 value",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50 },
          slug: { type: "string", description: "仅供回显校验：与当前 slug 不同会被拒绝" },
          flagValues: {
            type: "array",
            items: { type: "string" },
            description: "按 flags 池 value 多选（整体替换）",
          },
          wallpaperId: {
            type: ["integer", "null"],
            minimum: 1,
            description: "壁纸 id；null 取消设置",
          },
          spiderId: {
            type: ["integer", "null"],
            minimum: 1,
            description: "spider jar id；null 取消设置",
          },
        },
        example: { name: "客厅方案（改）", flagValues: ["youku", "qq"], wallpaperId: 1 },
      },
      ProfileMembersInput: {
        type: "object",
        description:
          "成员集合整体替换（set-replace）；省略的集合按空数组处理；siteIds 需不重复，数组顺序即展示顺序；liveMembers 顺序即 lives 与 live.txt 的输出顺序",
        properties: {
          siteIds: {
            type: "array",
            items: { type: "integer", minimum: 1 },
            description: "成员站点 id，数组顺序即 TVBox 中的展示顺序",
          },
          parseIds: { type: "array", items: { type: "integer", minimum: 1 } },
          liveMembers: {
            type: "array",
            items: { $ref: "#/components/schemas/ProfileLiveMember" },
            description: "直播成员：频道组 / 外部直播源 / 直播订阅",
          },
          siteOverrides: {
            type: "array",
            items: { $ref: "#/components/schemas/SiteMemberOverride" },
            description: "站点展示/播放覆盖；siteId 必须为当前成员",
          },
        },
        example: {
          siteIds: [1, 2],
          parseIds: [1],
          liveMembers: [
            { kind: "group", id: 1 },
            { kind: "subscription", id: 2, form: "external" },
          ],
          siteOverrides: [{ siteId: 2, playerType: 1, clickSelector: "ddrk.me;#id" }],
        },
      },
      FlagInput: {
        type: "object",
        required: ["value"],
        properties: {
          value: {
            type: "string",
            minLength: 1,
            maxLength: 50,
            description: "flag 值（不能含空白字符，全局唯一）",
          },
        },
        example: { value: "m3u8" },
      },
      WallpaperInput: {
        type: "object",
        required: ["name", "url"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50 },
          url: {
            type: "string",
            format: "uri",
            maxLength: 500,
            description: "http(s):// 开头的壁纸地址",
          },
        },
        example: { name: "深色壁纸", url: "https://example.com/wallpaper.jpg" },
      },
      SpiderJarInput: {
        type: "object",
        required: ["name", "url"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50 },
          url: {
            type: "string",
            format: "uri",
            maxLength: 500,
            description: "http(s):// 开头的 spider jar 地址",
          },
        },
        example: { name: "官方 spider", url: "https://example.com/spider.jar" },
      },
      SpiderJarCheckResult: {
        type: "object",
        required: ["ok", "latencyMs", "reason"],
        properties: {
          ok: { type: "boolean", description: "是否能请求到资源（GET 2xx）" },
          latencyMs: { type: "integer", minimum: 0, description: "请求耗时（毫秒）" },
          reason: { type: ["string", "null"], description: "失败原因；成功为 null" },
        },
      },
      ExternalConfigInput: {
        type: "object",
        required: ["name", "url"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50 },
          url: {
            type: "string",
            format: "uri",
            maxLength: 500,
            description: "http(s):// 开头的配置地址",
          },
          remark: { type: ["string", "null"], maxLength: 200 },
        },
        example: { name: "社区配置", url: "https://example.com/tvbox.json", remark: "收藏备用" },
      },
      ExternalConfigUpdateInput: {
        type: "object",
        description: "部分更新：仅提供的字段生效（至少提供一个字段）",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 50 },
          url: { type: "string", format: "uri", maxLength: 500 },
          remark: { type: ["string", "null"], maxLength: 200 },
        },
        example: { remark: "已过期" },
      },
      ExternalConfigCheckResult: {
        type: "object",
        required: ["ok", "siteCount", "reason", "latencyMs"],
        properties: {
          ok: { type: "boolean", description: "地址是否可达且可解析" },
          siteCount: { type: ["integer", "null"], minimum: 0, description: "成功时解析出的站点数" },
          reason: { type: ["string", "null"], description: "失败原因摘要" },
          latencyMs: {
            type: "integer",
            minimum: 0,
            description: "本次检测的响应耗时（毫秒，从发起抓取到解析完成；失败路径也记）",
          },
          via: { type: "string", description: "成功时的抓取来源标签（直连或镜像名）" },
        },
        example: { ok: true, siteCount: 12, reason: null, latencyMs: 183, via: "直连" },
      },
      ExternalConfigRaw: {
        type: "object",
        required: ["text", "via", "fetchedAt"],
        properties: {
          text: { type: ["string", "null"], description: "配置原文；从未拉取时为 null" },
          via: { type: ["string", "null"], description: "抓取来源标签（直连或镜像名）" },
          fetchedAt: {
            type: ["string", "null"],
            format: "date-time",
            description: "拉取时间；从未拉取为 null",
          },
        },
      },
      ExternalConfigParsed: {
        type: "object",
        required: ["sites", "lives", "parses", "spiders", "warnings", "via", "fetchedAt"],
        description:
          "从外部数据源已存快照解析出的配置块；不联网、不查库、不补全 spider host、不标库内已存在",
        properties: {
          sites: { type: "array", items: { type: "object" } },
          lives: { type: "array", items: { type: "object" } },
          parses: { type: "array", items: { type: "object" } },
          spiders: { type: "array", items: { type: "object" } },
          warnings: { type: "array", items: { type: "string" } },
          via: { type: ["string", "null"], description: "快照抓取来源标签" },
          fetchedAt: { type: ["string", "null"], format: "date-time", description: "快照拉取时间" },
        },
      },
      BatchSiteCheckRequest: {
        type: "object",
        required: ["checks"],
        properties: {
          checks: {
            type: "array",
            minItems: 1,
            maxItems: 100,
            items: {
              type: "object",
              required: ["type", "api"],
              properties: {
                type: { type: "integer", enum: [...SITE_TYPES] },
                api: {
                  type: "string",
                  minLength: 1,
                  maxLength: 500,
                  description: "接口地址（单条最多 500 字）",
                },
                host: {
                  type: ["string", "null"],
                  description: "已知首选资源站 host（作为首选候选优先探测）",
                },
                spiderType: {
                  type: ["string", "null"],
                  description: "type=3 爬虫引擎分类；省略时服务端按 api 推断",
                },
              },
            },
            description: "单次最多 100 条",
          },
        },
        example: {
          checks: [
            { type: 1, api: "https://example.com/api.php/provide/vod/" },
            { type: 0, api: "https://example.com/api.php/provide/vod/?ac=list" },
          ],
        },
      },
      BatchSiteCheckResponseItem: {
        type: "object",
        required: ["type", "api", "ok", "latencyMs", "reason", "targetHosts"],
        properties: {
          type: { type: "integer", enum: [...SITE_TYPES] },
          api: { type: "string" },
          ok: { type: "boolean" },
          latencyMs: { type: "integer", minimum: 0 },
          reason: { type: ["string", "null"] },
          targetHosts: {
            type: "array",
            description:
              "目标资源站候选及其可达性；脚本型爬虫为全部疑似目标站，其它类型为接口 host",
            items: {
              type: "object",
              required: ["host", "ok", "latencyMs"],
              properties: {
                host: { type: "string" },
                ok: { type: "boolean" },
                latencyMs: { type: "integer", minimum: 0 },
              },
            },
          },
        },
      },
      BatchSiteCheckResponse: {
        type: "object",
        required: ["results"],
        properties: {
          results: {
            type: "array",
            items: { $ref: "#/components/schemas/BatchSiteCheckResponseItem" },
            description: "与请求 checks 顺序一致",
          },
        },
      },
      LiveTxtImportResponse: {
        type: "object",
        required: ["groupsCreated", "channelsCreated", "urlsMerged", "warnings"],
        properties: {
          groupsCreated: { type: "integer", minimum: 0, description: "新建的直播分组数" },
          channelsCreated: { type: "integer", minimum: 0, description: "新建的频道数" },
          urlsMerged: { type: "integer", minimum: 0, description: "合并进已有频道的地址数" },
          warnings: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
  paths: {
    /* ============================== 系统 ============================== */
    "/api/ping": {
      get: {
        tags: ["系统"],
        operationId: "ping",
        summary: "健康检查",
        description: "公开端点：判断服务端是否可达，返回服务状态与当前时间。",
        security: [],
        responses: {
          "200": {
            description: "服务正常",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/PingResponse" } },
            },
          },
        },
      },
    },

    /* ============================== 认证 ============================== */
    "/api/auth/login": {
      post: {
        tags: ["认证"],
        operationId: "login",
        summary: "管理员登录",
        description:
          "公开端点：校验管理员用户名与密码，成功后写入 HttpOnly 会话 Cookie（tvbox_hub_session）。凭据存于数据库，首次启动未配置环境变量时用默认 admin/admin123 播种。",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LoginRequest" },
              example: { username: "admin", password: "your-password" },
            },
          },
        },
        responses: {
          "200": { description: "登录成功，会话 Cookie 已写入" },
          "400": {
            description: "缺少用户名或密码",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "用户名或密码错误",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/auth/status": {
      get: {
        tags: ["认证"],
        operationId: "getAuthStatus",
        summary: "查询登录页提示状态",
        description:
          "公开端点：仅返回 usingDefaultPassword（当前密码是否仍为默认 admin123），供登录页显示默认口令提示。不暴露用户名或密码。",
        security: [],
        responses: {
          "200": {
            description: "提示状态",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["usingDefaultPassword"],
                  properties: { usingDefaultPassword: { type: "boolean" } },
                },
                example: { usingDefaultPassword: true },
              },
            },
          },
        },
      },
    },
    "/api/auth/me": {
      get: {
        tags: ["认证"],
        operationId: "getCurrentUser",
        summary: "查询当前会话",
        description: "公开端点：返回当前会话的用户名；未登录或会话过期返回 401。",
        security: [],
        responses: {
          "200": {
            description: "当前登录用户",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["username"],
                  properties: { username: { type: "string" } },
                },
                example: { username: "admin" },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/auth/logout": {
      post: {
        tags: ["认证"],
        operationId: "logout",
        summary: "退出登录",
        description: "公开端点：清除会话 Cookie（置空并立即过期）。",
        security: [],
        responses: {
          "200": { description: "已退出登录" },
        },
      },
    },

    /* ============================== 真实站点 ============================== */
    "/api/resource-sites": {
      get: {
        tags: ["站点"],
        operationId: "listResourceSites",
        summary: "真实站点列表",
        description:
          "返回真实站点（互联网影视资源站）及其关联接口条数，host 唯一，name 可重复。每条带来源、上架状态、添加时间与更新时间。",
        parameters: [
          {
            name: "search",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "按站点名称模糊搜索",
          },
          listingStatusQueryParam,
        ],
        responses: {
          "200": { description: "真实站点列表" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["站点"],
        operationId: "createResourceSite",
        summary: "新建真实站点",
        description:
          "host（域名[:端口]，统一小写）不可重复；name（TVBox 列表展示名）允许重复，留空时首次添加自动识别上游名称（识别不到回退为 host），之后仅通过编辑改名。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["host"],
                properties: {
                  host: { type: "string", description: "资源站身份，域名[:端口]" },
                  name: {
                    type: "string",
                    maxLength: 100,
                    description: "展示名，允许重复；省略或留空时自动识别",
                  },
                  remark: { type: "string", maxLength: 500, description: "备注" },
                  source: dataSourceInput,
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "参数非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "host 或站点名称已存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/resource-sites/check-all": {
      post: {
        tags: ["站点"],
        operationId: "checkAllResourceSites",
        summary: "检测全部真实站点",
        description:
          "对所有真实站点并行探测 host 连通性并写入检测记录；只由手动请求触发，服务端不再定时自动检测，不改写站点名称。",
        responses: {
          "200": { description: "检测完成，返回 checked 与逐条结果" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/resource-sites/{id}": {
      get: {
        tags: ["站点"],
        operationId: "getResourceSiteDetail",
        summary: "站点详情",
        description: "返回站点实体及其下挂载的接口列表，供列表页点击查看。",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        responses: {
          "200": {
            description: "站点详情（site + interfaces）",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    site: {
                      type: "object",
                      properties: {
                        id: { type: "integer" },
                        host: { type: "string" },
                        name: { type: "string" },
                        iconUrl: { type: ["string", "null"] },
                        interfaceCount: { type: "integer" },
                        healthStatus: { type: "string" },
                      },
                    },
                    interfaces: { type: "array", items: { $ref: "#/components/schemas/Site" } },
                  },
                },
              },
            },
          },
          "400": {
            description: "站点 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "站点不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      put: {
        tags: ["站点"],
        operationId: "updateResourceSite",
        summary: "编辑真实站点",
        description: "可修改 host、name、备注与来源；host 不可重复，name 允许重复。",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  host: { type: "string" },
                  name: { type: "string" },
                  remark: { type: ["string", "null"] },
                  source: dataSourceInput,
                  listingStatus,
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "参数非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "站点不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "host 或站点名称已存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["站点"],
        operationId: "deleteResourceSite",
        summary: "删除真实站点",
        description: "删除站点只解除其接口的所属关系（siteId 置空），不删除接口。",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        responses: {
          "200": { description: "删除成功" },
          "404": {
            description: "站点不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 站点接口 ============================== */
    "/api/sites": {
      get: {
        tags: ["站点"],
        operationId: "listSites",
        summary: "站点列表",
        description:
          "按筛选条件与排序返回站点，并附带每个站点最近一次检测结果（lastCheck，无记录为 null）。",
        parameters: [
          {
            name: "search",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "按站点名称模糊搜索",
          },
          {
            name: "siteName",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "按所属站点名称模糊筛选",
          },
          {
            name: "type",
            in: "query",
            required: false,
            schema: { type: "array", items: { type: "integer", enum: [...SITE_TYPES] } },
            style: "form",
            explode: true,
            description:
              "按站点接入类型筛选，可多选（重复参数或逗号分隔）：0 XML / 1 CMS JSON / 3 爬虫 / 4 JSON 扩展",
          },
          {
            name: "spiderType",
            in: "query",
            required: false,
            schema: { type: "array", items: { type: "string", enum: [...SPIDER_TYPES] } },
            style: "form",
            explode: true,
            description:
              "按爬虫类型筛选 type=3 站点，可多选（重复参数或逗号分隔）：js / python / java / http / unknown",
          },
          {
            name: "sort",
            in: "query",
            required: false,
            schema: {
              type: "string",
              enum: ["name", "type", "createdAt", "updatedAt"],
              default: "createdAt",
            },
            description: "排序字段，默认 createdAt",
          },
          {
            name: "order",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["asc", "desc"], default: "desc" },
            description: "排序方向，默认 desc",
          },
          listingStatusQueryParam,
        ],
        responses: {
          "200": {
            description: "站点列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: {
                    items: { type: "array", items: { $ref: "#/components/schemas/Site" } },
                  },
                },
              },
            },
          },
          "400": {
            description: "筛选或排序参数非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["站点"],
        operationId: "createSite",
        summary: "新建站点",
        description: "创建站点并返回完整实体。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SiteInput" },
              example: {
                name: "示例站点",
                type: 1,
                url: "https://example.com/api.php/provide/vod/",
                portalUrl: "https://example.com",
                remark: "自建 CMS",
                tags: ["常用", "爬虫"],
              },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "请求体校验失败",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/sites/{id}": {
      put: {
        tags: ["站点"],
        operationId: "updateSite",
        summary: "更新站点",
        description: "部分更新站点字段；未提供的字段保持不变，至少提供一个字段。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "站点 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SiteUpdateInput" },
              example: { name: "改名后的站点", tags: ["常用"] },
            },
          },
        },
        responses: {
          "200": { description: "更新成功，返回更新后的站点" },
          "400": {
            description: "id 或请求体非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "站点不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["站点"],
        operationId: "deleteSite",
        summary: "删除站点",
        description: "删除站点（其检测记录随外键级联清理）。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "站点 id",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "站点 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "站点不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/resource-sites/{id}/check": {
      post: {
        tags: ["站点"],
        operationId: "checkResourceSite",
        summary: "检测单个真实站点",
        description:
          "只探测站点 host 的连通性（不看状态码与响应内容），写入检测记录并更新健康状态；接口不参与检测，不改写站点名称。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "站点 id",
          },
        ],
        responses: {
          "200": { description: "探测完成，返回本次结果（siteId、name、ok、latencyMs、reason）" },
          "400": {
            description: "站点 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "站点不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/resource-sites/batch/check": {
      post: {
        tags: ["站点"],
        operationId: "batchCheckResourceSites",
        summary: "批量检测指定真实站点",
        description:
          "只对 ids 指定的真实站点并行探测 host 连通性并写入检测记录，单次最多 100 条；不存在的 id 计入 missing，不改写站点名称。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "批量探测完成，返回 checked、missing 与逐条结果" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/resource-sites/batch/delete": {
      post: {
        tags: ["站点"],
        operationId: "batchDeleteResourceSites",
        summary: "批量删除指定真实站点",
        description:
          "按 ids 批量删除真实站点，其下接口只解除关联不会被删除，检测记录随站点清除，单次最多 100 条；不存在的 id 计入 missing。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "删除完成，返回 deleted 与 missing" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/sites/batch/delete": {
      post: {
        tags: ["站点"],
        operationId: "batchDeleteSites",
        summary: "批量删除站点",
        description:
          "按 ids 批量删除站点，级联清理检测记录与方案成员，单次最多 100 条；不存在的 id 计入 missing。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "删除完成，返回 deleted 与 missing" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/resource-sites/batch/listing-status": {
      post: {
        tags: ["站点"],
        operationId: "batchListingStatusResourceSites",
        summary: "批量上架 / 下架真实站点",
        description:
          "按 ids 批量设置真实站点的上架状态，单次最多 100 条；返回 updated（实际变更）、skipped（已是目标状态）、missing（不存在）。",
        requestBody: listingBatchRequestBody,
        responses: {
          "200": { description: "设置完成，返回 updated、skipped 与 missing" },
          "400": {
            description: "ids 或 listingStatus 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/sites/batch/listing-status": {
      post: {
        tags: ["站点"],
        operationId: "batchListingStatusSites",
        summary: "批量上架 / 下架站点接口",
        description:
          "按 ids 批量设置站点接口的上架状态，单次最多 100 条；返回 updated、skipped 与 missing。",
        requestBody: listingBatchRequestBody,
        responses: {
          "200": { description: "设置完成，返回 updated、skipped 与 missing" },
          "400": {
            description: "ids 或 listingStatus 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/batch/listing-status": {
      post: {
        tags: ["直播源"],
        operationId: "batchListingStatusLiveGroups",
        summary: "批量上架 / 下架频道组",
        description:
          "按 ids 批量设置频道组的上架状态，单次最多 100 条；返回 updated、skipped 与 missing。",
        requestBody: listingBatchRequestBody,
        responses: {
          "200": { description: "设置完成，返回 updated、skipped 与 missing" },
          "400": {
            description: "ids 或 listingStatus 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/channels/batch/listing-status": {
      post: {
        tags: ["直播源"],
        operationId: "batchListingStatusLiveChannels",
        summary: "批量上架 / 下架频道",
        description:
          "按 ids 批量设置直播频道的上架状态，单次最多 100 条；返回 updated、skipped 与 missing。",
        requestBody: listingBatchRequestBody,
        responses: {
          "200": { description: "设置完成，返回 updated、skipped 与 missing" },
          "400": {
            description: "ids 或 listingStatus 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/resource-sites/{id}/health-records": {
      get: {
        tags: ["站点"],
        operationId: "listResourceSiteHealthRecords",
        summary: "真实站点检测历史",
        description: "按探测时间倒序返回指定真实站点最近 50 条检测记录。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "站点 id",
          },
        ],
        responses: {
          "200": {
            description: "检测记录列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: {
                    items: {
                      type: "array",
                      items: { $ref: "#/components/schemas/HealthCheckRecord" },
                    },
                  },
                },
              },
            },
          },
          "400": {
            description: "站点 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/sites/import": {
      post: {
        tags: ["站点"],
        operationId: "importSiteEntries",
        summary: "执行配置导入",
        description:
          "按选中条目创建站点/直播频道/解析器/spider jar。站点接口按地址判重，地址一致直接跳过；按目标站 host 关联资源站点，不存在则以该 host 为身份与展示名新建；直播按组名复用分组；解析器/spider jar 按地址匹配池（overwrite 覆盖更新名称）。关联站点自动检测一次（type 3 无法探测则保持 unknown）。新建的站点、站点接口、频道组、频道与外部直播源来源记为 body.source 指向的外部数据源。返回各类导入统计与被跳过的条目。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SiteImportRequest" },
              example: {
                source: { type: "external-config", id: 3 },
                sites: [
                  {
                    name: "示例站点",
                    type: 1,
                    api: "https://example.com/api.php/provide/vod/",
                  },
                ],
                lives: [{ name: "直播", url: "https://example.com/live.txt" }],
                parses: [{ name: "示例解析", type: 0, url: "https://example.com/parse?url=" }],
              },
            },
          },
        },
        responses: {
          "200": {
            description:
              "导入完成，返回 imported / updated / livesImported / parsesImported / parsesUpdated / skipped / checkResults",
          },
          "400": {
            description: "未指明来源外部数据源（或其不存在）、未提供任何条目或请求体非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 配置版本 ============================== */
    "/api/config-versions/generate": {
      post: {
        tags: ["配置版本"],
        operationId: "generateConfigVersion",
        summary: "生成配置版本",
        description:
          "把默认方案当前的成员站点集合与生成的配置存为快照。仅保留最近 10 个版本，最旧的自动挤出。",
        responses: {
          "200": { description: "生成成功，返回 id、createdAt、siteCount" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/config-versions": {
      get: {
        tags: ["配置版本"],
        operationId: "listConfigVersions",
        summary: "配置版本列表",
        description: "倒序返回最近的配置版本元信息（最多 10 个）。",
        responses: {
          "200": {
            description: "版本列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: {
                    items: {
                      type: "array",
                      items: { $ref: "#/components/schemas/ConfigVersionSummary" },
                    },
                  },
                },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/config-versions/{id}": {
      get: {
        tags: ["配置版本"],
        operationId: "getConfigVersion",
        summary: "配置版本详情",
        description: "返回单个版本的元信息与完整配置 JSON 存档。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "版本 id",
          },
        ],
        responses: {
          "200": {
            description: "版本详情",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ConfigVersionDetail" } },
            },
          },
          "400": {
            description: "版本 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "版本不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/config-versions/{id}/rollback": {
      post: {
        tags: ["配置版本"],
        operationId: "rollbackConfigVersion",
        summary: "回滚配置版本",
        description:
          "先把当前默认方案状态自动存为新快照（可撤销回滚），再把成员站点集合恢复到目标版本。已删除的站点无法恢复，仅在 missingIds 中提示。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "目标版本 id",
          },
        ],
        responses: {
          "200": {
            description: "回滚完成，返回 autoSnapshotId、enabled、disabled、missingIds",
          },
          "400": {
            description: "版本 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "版本不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 直播源 ============================== */
    "/api/lives": {
      get: {
        tags: ["直播源"],
        operationId: "listLiveGroups",
        summary: "直播分组列表",
        description: "返回全部分组及其嵌套频道（频道按组内展示顺序排列）。",
        parameters: [listingStatusQueryParam],
        responses: {
          "200": {
            description: "直播分组列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: {
                    items: { type: "array", items: { $ref: "#/components/schemas/LiveGroup" } },
                  },
                },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["直播源"],
        operationId: "createLiveGroup",
        summary: "新建直播分组",
        description: "创建空分组；名称不可为空、最长 50 字，且不可重名。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LiveGroupInput" },
              example: { name: "央视" },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "名称非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "同名分组已存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/channels": {
      get: {
        tags: ["直播源"],
        operationId: "listLiveChannelLibrary",
        summary: "频道库列表",
        description:
          "返回全库频道（含未归属任何组的频道）及其所属分组 id，供频道组详情页检索添加。",
        parameters: [listingStatusQueryParam],
        responses: {
          "200": {
            description: "频道库列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: {
                    items: {
                      type: "array",
                      items: {
                        allOf: [
                          { $ref: "#/components/schemas/LiveChannel" },
                          {
                            type: "object",
                            required: ["groupIds"],
                            properties: {
                              groupIds: {
                                type: "array",
                                items: { type: "integer", minimum: 1 },
                                description: "所属分组 id（升序），空数组表示未分组",
                              },
                            },
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["直播源"],
        operationId: "createLiveChannelUngrouped",
        summary: "新建未分组频道",
        description:
          "新建不归属任何组的频道（进入频道库）；频道名全局唯一，重名返回 409。归属请在频道组详情页维护。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LiveChannelInput" },
              example: { name: "CCTV-1", urls: ["https://example.com/cctv1.m3u8"] },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "名称或地址非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "频道名已存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/{id}": {
      put: {
        tags: ["直播源"],
        operationId: "updateLiveGroup",
        summary: "更新直播分组",
        description: "部分更新分组名称、密码、来源或上架状态。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "分组 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LiveGroupUpdateInput" },
              example: { name: "央视" },
            },
          },
        },
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "id 或名称非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "分组不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["直播源"],
        operationId: "deleteLiveGroup",
        summary: "删除直播分组",
        description: "删除分组，仅解除其下频道的归属关联，不删除频道本身。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "分组 id",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "分组 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "分组不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/{id}/channels": {
      post: {
        tags: ["直播源"],
        operationId: "createLiveChannel",
        summary: "新建直播频道",
        description:
          "在指定分组下新建频道并归属该组；至少需要一个合法的 http(s) 播放地址。频道名全局唯一，重名返回 409。归属其他组可用 /channels/{id}/groups 增删。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "分组 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LiveChannelInput" },
              example: { name: "CCTV-1", urls: ["https://example.com/cctv1.m3u8"] },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "名称或地址非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "分组不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "频道名已存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/{id}/channels/order": {
      put: {
        tags: ["直播源"],
        operationId: "reorderLiveGroupChannels",
        summary: "调整频道在组内的展示顺序",
        description:
          "整体替换指定分组内频道的展示顺序；channelIds 必须恰好包含该分组当前全部频道且不重复。频道本身与其他组的归属不受影响。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "分组 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LiveChannelOrderRequest" },
            },
          },
        },
        responses: {
          "200": { description: "返回按新顺序排列的 channelIds" },
          "400": {
            description: "分组 id 或 channelIds 非法（未覆盖全部组内频道）",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "分组不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/channels/{id}/groups": {
      get: {
        tags: ["直播源"],
        operationId: "getLiveChannelGroups",
        summary: "读取频道归属的频道组",
        description: "返回频道当前归属的频道组 id（按组 id 升序）。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "频道 id",
          },
        ],
        responses: {
          "200": { description: "groupIds 数组" },
          "400": {
            description: "频道 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "频道不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      put: {
        tags: ["直播源"],
        operationId: "replaceLiveChannelGroups",
        summary: "整体替换频道归属的频道组",
        description:
          "一个频道可归属多个频道组；整体替换，空数组表示零组频道。删频道组不会删除频道。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "频道 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LiveChannelGroupsRequest" },
            },
          },
        },
        responses: {
          "200": { description: "groupIds 数组" },
          "400": {
            description: "groupIds 非法或组不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "频道不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/channels/{id}": {
      put: {
        tags: ["直播源"],
        operationId: "updateLiveChannel",
        summary: "更新直播频道",
        description:
          "部分更新频道名称或播放地址；提供 urls 时至少保留一个合法地址。频道名全局唯一，重名返回 409；归属组请用 /channels/{id}/groups。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "频道 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LiveChannelUpdateInput" },
              example: { urls: ["https://example.com/cctv1-hd.m3u8"] },
            },
          },
        },
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "id、名称或地址非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "频道不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "频道名已存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["直播源"],
        operationId: "deleteLiveChannel",
        summary: "删除直播频道",
        description: "硬删指定频道；其所有频道组归属与方案成员随之移除。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "频道 id",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "频道 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "频道不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/check-lines": {
      post: {
        tags: ["直播源"],
        summary: "检测频道播放线路连通性",
        description:
          "逐条 GET 探测播放线路（2xx/3xx 连通、8s 超时），纯探测不落库、不写健康记录；结果顺序与入参一致。单次最多 100 条。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["urls"],
                properties: {
                  urls: {
                    type: "array",
                    maxItems: 100,
                    description: "线路数组，兼容字符串（含 `$线路名`）与 {url,name} 对象",
                    items: {
                      oneOf: [
                        { type: "string" },
                        {
                          type: "object",
                          required: ["url"],
                          properties: {
                            url: { type: "string", format: "uri" },
                            name: { type: "string" },
                          },
                        },
                      ],
                    },
                  },
                },
              },
              example: { urls: [{ url: "https://example.com/cctv1.m3u8", name: "高清" }] },
            },
          },
        },
        responses: {
          "200": {
            description: "逐条结果，含 ok / latencyMs / reason",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["results"],
                  properties: {
                    results: {
                      type: "array",
                      items: {
                        type: "object",
                        required: ["url", "ok", "latencyMs", "reason"],
                        properties: {
                          url: { type: "string" },
                          name: { type: "string" },
                          ok: { type: "boolean" },
                          latencyMs: { type: "integer" },
                          reason: { type: ["string", "null"] },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          "400": { $ref: "#/components/schemas/Error" },
        },
      },
    },
    "/api/lives/import-txt": {
      post: {
        tags: ["直播源"],
        operationId: "importLiveTxt",
        summary: "导入直播源 TXT",
        description:
          "解析 TXT 并入库：同名分组归并，同频道（按频道名全局识别）跨组归属、线路合并去重，返回各类统计与解析告警。新建的频道组与频道来源记为导入（粘贴内容没有对应的外部源，标识与展示名为空）；命中已有条目时不改动其来源。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LiveTxtImportRequest" },
              example: { text: "央视,#genre#\nCCTV-1,https://example.com/cctv1.m3u8" },
            },
          },
        },
        responses: {
          "200": {
            description: "导入完成",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/LiveTxtImportResponse" },
              },
            },
          },
          "400": {
            description: "TXT 内容为空",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "422": {
            description: "未解析出任何分组",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/export": {
      get: {
        tags: ["直播源"],
        operationId: "exportLiveGroups",
        summary: "导出直播分组（可选格式与范围）",
        description: "按 format 导出 TXT 或 M3U；ids 省略时导出全部分组，否则只导出指定分组。",
        parameters: [
          {
            name: "format",
            in: "query",
            description: "导出格式，默认 txt",
            schema: { type: "string", enum: ["txt", "m3u"], default: "txt" },
          },
          {
            name: "ids",
            in: "query",
            description: "逗号分隔的分组 id，省略表示全部",
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": {
            description: "导出文本",
            content: { "text/plain": { schema: { type: "string" } } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/batch/delete": {
      post: {
        tags: ["直播源"],
        operationId: "batchDeleteLiveGroups",
        summary: "批量删除频道分组",
        description:
          "按 ids 批量删除分组，只解除频道归属、频道本身保留，单次最多 100 条；不存在的 id 计入 missing。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "删除完成，返回 deleted 与 missing" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/channels/batch/delete": {
      post: {
        tags: ["直播源"],
        operationId: "batchDeleteLiveChannels",
        summary: "批量删除直播频道",
        description:
          "按 ids 批量硬删频道，归属关联与方案成员级联移除，单次最多 100 条；不存在的 id 计入 missing。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "删除完成，返回 deleted 与 missing" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/lives/export-txt": {
      get: {
        tags: ["直播源"],
        operationId: "exportLiveTxt",
        summary: "导出直播源 TXT",
        description: "导出全部直播分组与频道为 TXT（备份/分享用，与方案成员无关）。",
        responses: {
          "200": {
            description: "TXT 文本",
            content: {
              "text/plain": {
                schema: { type: "string" },
                example: "央视,#genre#\nCCTV-1,https://example.com/cctv1.m3u8\n",
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 解析器 ============================== */
    "/api/parses": {
      get: {
        tags: ["解析器"],
        operationId: "listParses",
        summary: "解析器列表",
        description: "按 id 升序返回全部解析器（与配置输出顺序一致）。",
        responses: {
          "200": {
            description: "解析器列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: {
                    items: { type: "array", items: { $ref: "#/components/schemas/Parse" } },
                  },
                },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["解析器"],
        operationId: "createParse",
        summary: "新建解析器",
        description: "名称最长 50 字，类型必须是 0/1/2/3/4，地址最长 200 字。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ParseInput" },
              example: { name: "示例解析", type: 0, url: "https://example.com/parse?url=" },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "请求体校验失败",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/parses/{id}": {
      put: {
        tags: ["解析器"],
        operationId: "updateParse",
        summary: "更新解析器",
        description: "部分更新解析器名称、类型或地址。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "解析器 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ParseUpdateInput" },
              example: { name: "改名后的解析" },
            },
          },
        },
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "id 或请求体非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "解析器不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["解析器"],
        operationId: "deleteParse",
        summary: "删除解析器",
        description: "删除指定解析器。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "解析器 id",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "解析器 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "解析器不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 配置方案 ============================== */
    "/api/profiles/pool-options": {
      get: {
        tags: ["配置方案"],
        operationId: "getProfilePoolOptions",
        summary: "方案搭配选项",
        description:
          "只读返回 flags 池的 value 集合，以及壁纸、spider jar 池的 id/name/url，供方案编辑器搭配区使用。",
        responses: {
          "200": {
            description: "可选设置项",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ProfilePoolOptionsResponse" },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/profiles": {
      get: {
        tags: ["配置方案"],
        operationId: "listProfiles",
        summary: "方案列表",
        description: "按创建序返回全部方案（默认方案在最前）。",
        responses: {
          "200": {
            description: "方案列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: {
                    items: { type: "array", items: { $ref: "#/components/schemas/Profile" } },
                  },
                },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["配置方案"],
        operationId: "createProfile",
        summary: "新建方案",
        description:
          "名称最长 50 字；slug 必须符合 1~32 位小写字母/数字/连字符且不可使用保留字，重复时返回 409。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ProfileCreateInput" },
              example: { name: "客厅方案", slug: "living-room" },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "名称或 slug 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "slug 已被使用",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/profiles/{key}": {
      put: {
        tags: ["配置方案"],
        operationId: "updateProfile",
        summary: "更新方案",
        description:
          "按 id 或 slug 寻址（纯数字优先按 id）。可改名、整体替换 flags 多选、单选/取消壁纸与 spider jar；slug 创建后不可修改。",
        parameters: [
          {
            name: "key",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "方案 id 或 slug（默认方案可传 default）",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ProfileUpdateInput" },
              example: { name: "客厅方案（改）", flagValues: ["youku", "qq"], wallpaperId: 1 },
            },
          },
        },
        responses: {
          "200": { description: "更新成功，返回方案字段与 flagValues" },
          "400": {
            description: "请求体非法或尝试修改 slug",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "方案不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["配置方案"],
        operationId: "deleteProfile",
        summary: "删除方案",
        description:
          "按 id 或 slug 寻址删除方案；默认方案（slug=default）不可删除，成员关系随方案级联清理。",
        parameters: [
          {
            name: "key",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "方案 id 或 slug（默认方案可传 default）",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "尝试删除默认方案",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "方案不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/profiles/{key}/members": {
      get: {
        tags: ["配置方案"],
        operationId: "getProfileMembers",
        summary: "读取方案成员",
        description:
          "按 id 或 slug 寻址，返回成员站点/频道/解析器 id 集合，并附带该方案已选的 flags。",
        parameters: [
          {
            name: "key",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "方案 id 或 slug（默认方案可传 default）",
          },
        ],
        responses: {
          "200": {
            description: "成员集合与 flags",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ProfileMembersWithFlags" },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "方案不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      put: {
        tags: ["配置方案"],
        operationId: "replaceProfileMembers",
        summary: "整体替换方案成员",
        description:
          "按 set-replace 语义整体替换站点/解析器/直播成员集合；省略的集合按空数组处理。flags 不在此维护。",
        parameters: [
          {
            name: "key",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "方案 id 或 slug（默认方案可传 default）",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ProfileMembersInput" },
              example: { siteIds: [1, 2], parseIds: [1], liveMembers: [{ kind: "group", id: 1 }] },
            },
          },
        },
        responses: {
          "200": { description: "替换成功，返回最新成员集合与 flags" },
          "400": {
            description: "成员集合不是正整数 id 数组",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "方案不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 账号设置 ============================== */
    "/api/settings/account": {
      get: {
        tags: ["账号设置"],
        operationId: "getAccount",
        summary: "查询当前账号信息",
        description: "返回当前管理员用户名与是否仍为默认口令；不返回密码或哈希。",
        responses: {
          "200": {
            description: "账号信息",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["username", "usingDefaultPassword"],
                  properties: {
                    username: { type: "string" },
                    usingDefaultPassword: { type: "boolean" },
                  },
                },
                example: { username: "admin", usingDefaultPassword: true },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      put: {
        tags: ["账号设置"],
        operationId: "updateAccount",
        summary: "修改账号密码",
        description:
          "须提供当前密码校验；用户名去空格后 1~32 位、新密码至少 8 位。成功后凭据版本号递增，所有已签发会话立即失效。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["currentPassword", "username", "password"],
                properties: {
                  currentPassword: { type: "string" },
                  username: { type: "string" },
                  password: { type: "string" },
                },
              },
              example: { currentPassword: "admin123", username: "admin", password: "new-password" },
            },
          },
        },
        responses: {
          "200": { description: "修改成功，旧会话已失效" },
          "400": {
            description: "字段缺失或校验失败",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "当前密码错误或未登录",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 设置项池 ============================== */
    "/api/settings-pools": {
      get: {
        tags: ["设置项池"],
        operationId: "getSettingsPools",
        summary: "设置项池总览",
        description:
          "一次返回 flags、壁纸、spider jar 三个池的全部条目，并附各自的引用方案（删除前提示用）。",
        responses: {
          "200": {
            description: "三类设置项池",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SettingsPoolsResponse" },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/flags": {
      post: {
        tags: ["设置项池"],
        operationId: "createFlag",
        summary: "新增 flag",
        description: "flag 值不能为空、最长 50 字、不能含空白字符，且全局唯一。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/FlagInput" },
              example: { value: "m3u8" },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "flag 值非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "flag 已存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/flags/{id}": {
      put: {
        tags: ["设置项池"],
        operationId: "updateFlag",
        summary: "更新 flag",
        description: "修改 flag 值；与其它条目重复时返回 409。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "flag id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/FlagInput" },
              example: { value: "m3u8" },
            },
          },
        },
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "id 或 flag 值非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "flag 不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "flag 已存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["设置项池"],
        operationId: "deleteFlag",
        summary: "删除 flag",
        description: "删除 flag；引用该 flag 的方案随外键级联，不再包含该值。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "flag id",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "flag id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "flag 不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/wallpapers": {
      post: {
        tags: ["设置项池"],
        operationId: "createWallpaper",
        summary: "新增壁纸",
        description: "名称最长 50 字，地址必须是 http(s):// 绝对地址且最长 500 字。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/WallpaperInput" },
              example: { name: "深色壁纸", url: "https://example.com/wallpaper.jpg" },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "名称或地址非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/wallpapers/{id}": {
      put: {
        tags: ["设置项池"],
        operationId: "updateWallpaper",
        summary: "更新壁纸",
        description: "名称与地址均为必填（整体更新）。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "壁纸 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/WallpaperInput" },
              example: { name: "深色壁纸", url: "https://example.com/wallpaper.jpg" },
            },
          },
        },
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "id、名称或地址非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "壁纸不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["设置项池"],
        operationId: "deleteWallpaper",
        summary: "删除壁纸",
        description: "删除壁纸；引用它的方案 wallpaperId 由外键置 null。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "壁纸 id",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "壁纸 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "壁纸不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/spider-jars": {
      post: {
        tags: ["设置项池"],
        operationId: "createSpiderJar",
        summary: "新增 spider jar",
        description: "名称最长 50 字，地址必须是 http(s):// 绝对地址且最长 500 字。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SpiderJarInput" },
              example: { name: "官方 spider", url: "https://example.com/spider.jar" },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "名称或地址非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/spider-jars/batch/delete": {
      post: {
        tags: ["设置项池"],
        operationId: "batchDeleteSpiderJars",
        summary: "批量删除 spider jar",
        description:
          "按 ids 批量删除 spider jar，单次最多 100 条；引用它们的方案 spiderId 与绑定接口的 jarId 由外键置 null，不存在的 id 计入 missing。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "删除完成，返回 deleted 与 missing" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/spider-jars/batch/check": {
      post: {
        tags: ["设置项池"],
        operationId: "batchCheckSpiderJars",
        summary: "批量检测 spider jar 地址",
        description:
          "对 ids 指定的 spider jar 并发请求其地址，2xx 即判定可请求到资源并写入健康状态，单次最多 100 条；不存在的 id 计入 missing。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "检测完成，返回 checked / missing / results" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/spider-jars/{id}": {
      put: {
        tags: ["设置项池"],
        operationId: "updateSpiderJar",
        summary: "更新 spider jar",
        description: "名称与地址均为必填（整体更新）。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "spider jar id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SpiderJarInput" },
              example: { name: "官方 spider", url: "https://example.com/spider.jar" },
            },
          },
        },
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "id、名称或地址非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "Spider 不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["设置项池"],
        operationId: "deleteSpiderJar",
        summary: "删除 spider jar",
        description: "删除 spider jar；引用它的方案 spiderId 由外键置 null。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "spider jar id",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "spider jar id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "Spider 不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 外部配置源 ============================== */
    "/api/settings-pools/spider-jars/{id}/check": {
      post: {
        tags: ["设置项池"],
        operationId: "checkSpiderJar",
        summary: "检测 spider jar 地址是否可请求到资源",
        description:
          "GET spider jar 地址，2xx 即判定可请求到资源并返回耗时；即时返回并写入健康状态，不下载响应体。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "spider jar id",
          },
        ],
        responses: {
          "200": {
            description: "探测结果 ok / latencyMs / reason",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SpiderJarCheckResult" },
              },
            },
          },
          "400": {
            description: "id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "Spider 不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/settings-pools/spider-jars/{id}/interfaces": {
      get: {
        tags: ["设置项池"],
        operationId: "listSpiderJarInterfaces",
        summary: "查询 Jar 包绑定的 Java 接口",
        description: "返回绑定到该 Jar 包的 Java 站点接口列表，供方案编辑器选包后勾选加入成员。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "spider jar id",
          },
        ],
        responses: {
          "200": {
            description: "绑定的 Java 站点接口列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    items: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          id: { type: "integer" },
                          name: { type: "string" },
                          url: { type: "string" },
                          siteId: { type: ["integer", "null"] },
                          siteName: { type: ["string", "null"] },
                          spiderType: { type: ["string", "null"] },
                          listingStatus: { type: "string", enum: ["listed", "unlisted"] },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          "400": {
            description: "spider jar id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "Spider 不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 外部配置源 ============================== */
    "/api/external-configs": {
      get: {
        tags: ["外部配置源"],
        operationId: "listExternalConfigs",
        summary: "外部配置源列表",
        description: "按 id 升序返回全部收藏的 TVBox 配置地址及最近一次地址级检测结果。",
        responses: {
          "200": {
            description: "外部配置源列表",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: {
                    items: {
                      type: "array",
                      items: { $ref: "#/components/schemas/ExternalConfig" },
                    },
                  },
                },
              },
            },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["外部配置源"],
        operationId: "createExternalConfig",
        summary: "新增外部配置源",
        description:
          "名称最长 50 字，地址必须是 http(s):// 开头且最长 500 字，备注最长 200 字；地址不要求唯一。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ExternalConfigInput" },
              example: {
                name: "社区配置",
                url: "https://example.com/tvbox.json",
                remark: "收藏备用",
              },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "请求体校验失败",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-configs/{id}": {
      put: {
        tags: ["外部配置源"],
        operationId: "updateExternalConfig",
        summary: "更新外部配置源",
        description: "部分更新，至少提供一个字段。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "外部数据源 id",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ExternalConfigUpdateInput" },
              example: { remark: "已过期" },
            },
          },
        },
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "id 或请求体非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "外部数据源不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["外部配置源"],
        operationId: "deleteExternalConfig",
        summary: "删除外部配置源",
        description: "删除收藏记录（无引用关系，可直接删）。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "外部数据源 id",
          },
        ],
        responses: {
          "200": { description: "删除成功" },
          "400": {
            description: "外部数据源 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "外部数据源不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-configs/{id}/raw": {
      get: {
        tags: ["外部配置源"],
        operationId: "getExternalConfigRaw",
        summary: "读取最近一次拉取的配置原文",
        description:
          "读取记录中保存的最近一次拉取快照，不访问网络。从未拉取时 text 为 null。原文不随列表返回，避免大字段。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "外部数据源 id",
          },
        ],
        responses: {
          "200": {
            description: "配置原文快照",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ExternalConfigRaw" } },
            },
          },
          "400": {
            description: "id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "外部数据源不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["外部配置源"],
        operationId: "refreshExternalConfigRaw",
        summary: "重新拉取并更新配置原文",
        description:
          "按记录地址重新抓取配置原文（服务端抓取，含 GitHub raw 镜像回退），覆盖保存为该外部数据源的最近一次快照。更新前由前端让用户确认。非 JSON 内容（如直播 TXT）原样返回。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "外部数据源 id",
          },
        ],
        responses: {
          "200": {
            description: "配置原文（已保存）",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ExternalConfigRaw" } },
            },
          },
          "400": {
            description: "id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "外部数据源不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "502": {
            description: "抓取失败",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    "/api/external-configs/{id}/parsed": {
      get: {
        tags: ["外部配置源"],
        operationId: "getExternalConfigParsed",
        summary: "解析已保存的配置原文",
        description:
          "用该外部数据源已保存的配置原文快照解析出站点/直播/解析器/Spider jar 四块与跳过条目，供详情页直接展示。只读本地快照，不访问网络、不查库、不补全 spider host、不标记库内已存在。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "外部数据源 id",
          },
        ],
        responses: {
          "200": {
            description: "解析后的配置块",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ExternalConfigParsed" } },
            },
          },
          "400": {
            description: "id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "外部数据源不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "422": {
            description: "无快照或原文解析失败",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    "/api/external-configs/{id}/check": {
      post: {
        tags: ["外部配置源"],
        operationId: "checkExternalConfig",
        summary: "外部数据源地址级检测",
        description:
          "抓取该地址并尝试解析为 TVBox 配置，把最新结果写回记录（成功记站点数，失败记原因摘要，耗时记毫秒数）。响应 latencyMs 为本次请求到收到响应的间隔毫秒数。仅地址级，站点级结果不落库。",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer", minimum: 1 },
            description: "外部数据源 id",
          },
        ],
        responses: {
          "200": {
            description: "检测完成",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ExternalConfigCheckResult" },
              },
            },
          },
          "400": {
            description: "外部数据源 id 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "外部数据源不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    "/api/external-configs/batch/delete": {
      post: {
        tags: ["外部配置源"],
        operationId: "batchDeleteExternalConfigs",
        summary: "批量删除外部数据源",
        description:
          "按 ids 批量删除外部数据源，单次最多 100 条；不存在的 id 计入 missing。已导入站点不受影响。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "删除完成，返回 deleted / missing" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    "/api/external-configs/batch/check": {
      post: {
        tags: ["外部配置源"],
        operationId: "batchCheckExternalConfigs",
        summary: "批量检测外部数据源地址",
        description:
          "对 ids 指定的外部数据源并发执行地址级检测并把结果写回记录，单次最多 100 条；不存在的 id 计入 missing。仅地址级，站点级结果不落库。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "检测完成，返回 checked / missing / results" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 站点检测 ============================== */
    "/api/site-checks/batch": {
      post: {
        tags: ["站点检测"],
        operationId: "batchCheckSites",
        summary: "批量探测站点",
        description:
          "按 {type, api} 探测，不依赖站点 id，导入前即可检测；纯探测，不写 sites / health_checks 表。单次最多 100 条，结果顺序与请求一致。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/BatchSiteCheckRequest" },
              example: {
                checks: [
                  { type: 1, api: "https://example.com/api.php/provide/vod/" },
                  { type: 0, api: "https://example.com/api.php/provide/vod/?ac=list" },
                ],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "探测完成",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/BatchSiteCheckResponse" },
              },
            },
          },
          "400": {
            description: "checks 缺失/为空/超限或条目非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 外部直播源 ============================== */
    "/api/external-live-sources": {
      get: {
        tags: ["外部直播源"],
        operationId: "listExternalLiveSources",
        summary: "外部直播源列表",
        responses: {
          "200": { description: "外部直播源列表" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["外部直播源"],
        operationId: "createExternalLiveSource",
        summary: "新建外部直播源",
        description:
          "创建后自动抓取一次订阅内容并识别 category（txt / m3u）；抓取失败仍创建记录，hasSnapshot 为 false。不带 source 时来源记为手动添加；外部直播源只记录来源，不设上架 / 下架。",
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "参数非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "地址已存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-live-sources/batch/delete": {
      post: {
        tags: ["外部直播源"],
        operationId: "batchDeleteExternalLiveSources",
        summary: "批量删除外部直播源",
        description:
          "按 ids 批量删除外部直播源，单次最多 100 条；不存在的 id 计入 missing。已导入频道不受影响。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "删除完成，返回 deleted / missing" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-live-sources/batch/check": {
      post: {
        tags: ["外部直播源"],
        operationId: "batchCheckExternalLiveSources",
        summary: "批量检测外部直播源连通性",
        description:
          "对 ids 指定的外部直播源并发探测订阅地址，2xx 即连通并写入健康状态，单次最多 100 条；不存在的 id 计入 missing。不解析内容、不改写快照。",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids"],
                properties: {
                  ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "检测完成，返回 checked / missing / results" },
          "400": {
            description: "ids 非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-live-sources/{id}": {
      put: {
        tags: ["外部直播源"],
        operationId: "updateExternalLiveSource",
        summary: "更新外部直播源",
        description: "可修改名称、type、epg、playerType 与来源（source）；省略 source 时保持不变。",
        responses: {
          "200": { description: "更新成功" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["外部直播源"],
        operationId: "deleteExternalLiveSource",
        summary: "删除外部直播源",
        responses: {
          "200": { description: "删除成功" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-live-sources/{id}/raw": {
      get: {
        tags: ["外部直播源"],
        operationId: "getExternalLiveSourceRaw",
        summary: "读取最近快照原文",
        description: "只读已存快照、不联网；未抓取时返回 text 为 null。",
        responses: {
          "200": { description: "快照原文（可能为 null）" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["外部直播源"],
        operationId: "refreshExternalLiveSource",
        summary: "显式重新拉取快照",
        description:
          "联网抓取并覆盖快照；失败保留旧快照。首次添加时会自动抓取一次，此处是显式补抓入口。成功后按快照自动识别并写回 category（txt / m3u）。",
        responses: {
          "200": { description: "抓取成功并已覆盖快照，返回 category" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "502": {
            description: "抓取失败",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-live-sources/{id}/check": {
      post: {
        tags: ["外部直播源"],
        operationId: "checkExternalLiveSource",
        summary: "测试订阅地址连通性",
        description:
          "GET 订阅地址，2xx 即连通并返回耗时；即时返回并写入外部直播源健康状态，不解析内容、不改写快照。",
        responses: {
          "200": { description: "探测结果 ok / latencyMs / reason" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-live-sources/{id}/parsed": {
      get: {
        tags: ["外部直播源"],
        operationId: "parseExternalLiveSource",
        summary: "只读解析最近快照（TXT/M3U）",
        responses: {
          "200": { description: "解析出的频道组" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "422": {
            description: "还没有快照",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/external-live-sources/{id}/import": {
      post: {
        tags: ["外部直播源"],
        operationId: "importExternalLiveSourceChannels",
        summary: "勾选频道导入到频道池",
        description:
          "只导入提交的组与频道：新建的频道组与频道来源记为从该外部直播源导入；同名归并、合并线路命中的已有条目不改动来源。",
        responses: {
          "200": { description: "导入统计" },
          "400": {
            description: "未选择任何频道组",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 直播订阅 ============================== */
    "/api/live-subscriptions": {
      get: {
        tags: ["直播订阅"],
        operationId: "listLiveSubscriptions",
        summary: "直播订阅列表",
        responses: {
          "200": { description: "订阅列表（含有序频道组）" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      post: {
        tags: ["直播订阅"],
        operationId: "createLiveSubscription",
        summary: "新建直播订阅",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "slug"],
                properties: {
                  name: { type: "string", minLength: 1, maxLength: 50 },
                  slug: { type: "string", pattern: "^[a-z0-9-]{1,32}$" },
                  epg: { type: "string" },
                  playerType: { type: "integer" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "创建成功" },
          "400": {
            description: "参数非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "409": {
            description: "slug 已被占用",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/live-subscriptions/{id}": {
      put: {
        tags: ["直播订阅"],
        operationId: "updateLiveSubscription",
        summary: "更新直播订阅（slug 不可改）",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } },
        ],
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "参数非法",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "订阅不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      delete: {
        tags: ["直播订阅"],
        operationId: "deleteLiveSubscription",
        summary: "删除直播订阅（不影响频道组）",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } },
        ],
        responses: {
          "200": { description: "删除成功" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "订阅不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/live-subscriptions/{id}/groups": {
      get: {
        tags: ["直播订阅"],
        operationId: "getLiveSubscriptionGroups",
        summary: "读取订阅的频道组成员（有序）",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } },
        ],
        responses: {
          "200": { description: "groupIds 与有序组明细" },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "订阅不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
      put: {
        tags: ["直播订阅"],
        operationId: "setLiveSubscriptionGroups",
        summary: "整体替换订阅的频道组成员（数组顺序即展示顺序）",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } },
        ],
        responses: {
          "200": { description: "更新成功" },
          "400": {
            description: "groupIds 非法或组不存在",
            content: { "application/json": { schema: errorResponse } },
          },
          "401": {
            description: "未登录或会话已过期",
            content: { "application/json": { schema: errorResponse } },
          },
          "404": {
            description: "订阅不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
    "/api/live/s/{file}": {
      get: {
        tags: ["配置输出"],
        operationId: "getLiveSubscriptionTxt",
        summary: "直播订阅 TXT 地址",
        description:
          "公开端点：file 形如 `{slug}.txt`，输出该订阅全部频道组的 TXT，保留组密码与线路名。",
        security: [],
        parameters: [
          {
            name: "file",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "{slug}.txt",
          },
        ],
        responses: {
          "200": {
            description: "订阅 TXT",
            content: { "text/plain": { schema: { type: "string" } } },
          },
          "404": {
            description: "订阅不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },

    /* ============================== 配置输出 ============================== */
    "/api/config/live.txt": {
      get: {
        tags: ["配置输出"],
        operationId: "getDefaultLiveTxt",
        summary: "默认方案直播源输出",
        description:
          "公开端点：TVBox 客户端 lives 指向的直播源地址。内容为默认方案成员频道，分组由频道成员派生。",
        security: [],
        responses: {
          "200": {
            description: "直播源 TXT",
            content: {
              "text/plain": {
                schema: { type: "string" },
                example: "央视,#genre#\nCCTV-1,https://example.com/cctv1.m3u8\n",
              },
            },
          },
        },
      },
    },
    "/api/config/repo.json": {
      get: {
        tags: ["配置输出"],
        operationId: "getDefaultRepoConfig",
        summary: "默认方案单仓配置输出",
        description:
          "公开端点：默认方案（slug=default）生成的 TVBox 单仓配置，地址固定，供电视端零感知接入。lives 指向该方案的 live.txt 地址。",
        security: [],
        responses: {
          "200": {
            description: "TVBox 单仓配置",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/TvboxRepoConfig" } },
            },
          },
        },
      },
    },
    "/api/config/p/{file}": {
      get: {
        tags: ["配置输出"],
        operationId: "getProfileConfig",
        summary: "自定义方案配置输出",
        description:
          "公开端点：按文件名输出自定义方案配置。file 形如 `{slug}.json`（返回单仓配置）或 `{slug}.txt`（返回该方案的直播源 TXT）。文件名不匹配或方案不存在时返回 404。",
        security: [],
        parameters: [
          {
            name: "file",
            in: "path",
            required: true,
            schema: { type: "string", pattern: "^[a-z0-9-]+\\.(json|txt)$" },
            description: "文件名：方案 slug 加 .json 或 .txt 后缀",
            example: "living-room.json",
          },
        ],
        responses: {
          "200": {
            description: "方案配置：.json 返回单仓配置，.txt 返回直播源文本",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/TvboxRepoConfig" } },
              "text/plain": {
                schema: { type: "string" },
                example: "央视,#genre#\nCCTV-1,https://example.com/cctv1.m3u8\n",
              },
            },
          },
          "404": {
            description: "文件名不合法或方案不存在",
            content: { "application/json": { schema: errorResponse } },
          },
        },
      },
    },
  },
};
