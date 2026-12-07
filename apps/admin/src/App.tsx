import { useEffect, useState } from "react";
import { Layout, Card, Tag, Typography, Spin } from "antd";
import type { PingResponse } from "@tvbox-hub/shared";

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;

/** 后台导航菜单（票 02 起逐步填充真实功能页） */
const MENU_ITEMS = ["概览", "站点管理", "直播源", "解析器", "配置版本"];

interface PingState {
  loading: boolean;
  data?: PingResponse;
  error?: string;
}

export default function App() {
  const [ping, setPing] = useState<PingState>({ loading: true });

  useEffect(() => {
    fetch("/api/ping")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<PingResponse>;
      })
      .then((data) => setPing({ loading: false, data }))
      .catch((err: unknown) =>
        setPing({
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
  }, []);

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Sider theme="dark">
        <div style={{ color: "#fff", padding: 20, fontWeight: 600, fontSize: 16 }}>
          TVBox Hub
        </div>
        {MENU_ITEMS.map((item) => (
          <div key={item} style={{ color: "#ffffffa6", padding: "10px 24px" }}>
            {item}
          </div>
        ))}
      </Sider>
      <Layout>
        <Header style={{ background: "#fff", paddingInline: 24 }}>
          <Title level={4} style={{ margin: 0, lineHeight: "56px" }}>
            概览
          </Title>
        </Header>
        <Content style={{ padding: 24 }}>
          <Card title="服务端状态" style={{ maxWidth: 480 }}>
            {ping.loading && <Spin />}
            {!ping.loading && ping.data && (
              <>
                <p>
                  连接状态：{" "}
                  <Tag color="green">正常</Tag>
                </p>
                <Text type="secondary">
                  服务端时间：{new Date(ping.data.serverTime).toLocaleString("zh-CN")}
                </Text>
              </>
            )}
            {!ping.loading && ping.error && (
              <>
                <p>
                  连接状态：{" "}
                  <Tag color="red">异常</Tag>
                </p>
                <Text type="danger">{ping.error}</Text>
                <p style={{ marginTop: 12 }}>
                  <Text type="secondary">请确认服务端已启动（默认 http://localhost:3100）</Text>
                </p>
              </>
            )}
          </Card>
        </Content>
      </Layout>
    </Layout>
  );
}
