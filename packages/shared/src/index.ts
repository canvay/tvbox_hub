/**
 * 跨端共享的类型定义与纯函数（TVBox 配置结构、生成/解析逻辑等）。
 * 本包不得引入网络、数据库等副作用依赖——它是纯类型与纯函数的集合。
 */

/** 服务端 ping 端点的响应结构 */
export interface PingResponse {
  status: "ok";
  /** 服务端当前时间（ISO 8601） */
  serverTime: string;
}
