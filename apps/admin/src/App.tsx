import { useEffect, useState } from "react";
import { Button, Card, Layout, Menu, Spin, Tag, Typography } from "antd";
import type { PingResponse } from "@tvbox-hub/shared";
import Login from "./pages/Login";
import Sites from "./pages/Sites";
import Preview from "./pages/Preview";
import Versions from "./pages/Versions";
import Lives from "./pages/Lives";
import Parses from "./pages/Parses";

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;

/** 后台导航：票 09/10/06 逐步填充直播源、解析器、配置版本页 */
const MENU_ITEMS = [
  { key: "overview", label: "概览" },
  { key: "sites", label: "站点管理" },
  { key: "preview", label: "配置预览" },
  { key: "lives", label: "直播源" },
  { key: "parses", label: "解析器" },
  { key: "versions", label: "配置版本" },
];

type AuthState = "checking" | "anon" | "authed";
type PageKey = "overview" | "sites" | "preview" | "lives" | "parses" | "versions";

interface PingState {
  loading: boolean;
  data?: PingResponse;
  error?: string;
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [page, setPage] = useState<PageKey>("overview");
  const [ping, setPing] = useState<PingState>({ loading: true });

  // 启动时探测登录态；ping 状态只在已登录时拉取
  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => setAuth(res.ok ? "authed" : "anon"))
      .catch(() => setAuth("anon"));
  }, []);

  useEffect(() => {
    if (auth !== "authed") return;
    setPing({ loading: true });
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
  }, [auth]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuth("anon");
  }

  if (auth === "checking") {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Spin tip="正在检查登录状态…" size="large" />
      </div>
    );
  }

  if (auth === "anon") {
    return <Login onLogin={() => setAuth("authed")} />;
  }

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Sider theme="dark">
        <div style={{ color: "#fff", padding: 20, fontWeight: 600, fontSize: 16 }}>
          TVBox Hub
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[page]}
          onClick={(e) => setPage(e.key as PageKey)}
          items={MENU_ITEMS}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            background: "#fff",
            paddingInline: 24,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Title level={4} style={{ margin: 0 }}>
            {MENU_ITEMS.find((m) => m.key === page)?.label}
          </Title>
          <Button onClick={handleLogout}>退出登录</Button>
        </Header>
        <Content style={{ padding: 24 }}>
          {page === "overview" && (
            <Card title="服务端状态" style={{ maxWidth: 480 }}>
              {ping.loading && <Spin />}
              {!ping.loading && ping.data && (
                <>
                  <p>
                    连接状态： <Tag color="green">正常</Tag>
                  </p>
                  <Text type="secondary">
                    服务端时间：{new Date(ping.data.serverTime).toLocaleString("zh-CN")}
                  </Text>
                </>
              )}
              {!ping.loading && ping.error && (
                <>
                  <p>
                    连接状态： <Tag color="red">异常</Tag>
                  </p>
                  <Text type="danger">{ping.error}</Text>
                  <p style={{ marginTop: 12 }}>
                    <Text type="secondary">
                      请确认服务端已启动（默认 http://localhost:3100）
                    </Text>
                  </p>
                </>
              )}
            </Card>
          )}
          {page === "sites" && <Sites />}
          {page === "preview" && <Preview />}
          {page === "lives" && <Lives />}
          {page === "parses" && <Parses />}
          {page === "versions" && <Versions />}
        </Content>
      </Layout>
    </Layout>
  );
}
