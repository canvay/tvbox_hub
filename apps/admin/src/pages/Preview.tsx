import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Space, Typography, message } from "antd";
import type { TvboxRepoConfig } from "@tvbox-hub/shared";

const { Text, Paragraph } = Typography;

/**
 * 配置预览：展示当前将输出给 TVBox 的单仓配置 JSON 与填入地址。
 * 版本历史/回滚在票 06 叠加。
 */
export default function Preview() {
  const [config, setConfig] = useState<TvboxRepoConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  const configUrl = `${window.location.origin}/api/config/repo.json`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/config/repo.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setConfig((await res.json()) as TvboxRepoConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyUrl() {
    await navigator.clipboard.writeText(configUrl);
    messageApi.success("地址已复制，粘贴到 TVBox 配置即可");
  }

  return (
    <Card
      title="配置预览"
      extra={
        <Space>
          <Button onClick={() => void load()}>刷新</Button>
          <Button type="primary" onClick={() => void copyUrl()}>
            复制配置地址
          </Button>
        </Space>
      }
    >
      {contextHolder}
      <Alert
        type="info"
        showIcon
        message="把下面的地址填入 TVBox（设置 → 配置地址），后台启停站点后电视端即时生效"
        style={{ marginBottom: 16 }}
      />
      <Paragraph copyable={{ text: configUrl }}>
        <Text code>{configUrl}</Text>
      </Paragraph>
      {error && <Alert type="error" showIcon message={`加载失败：${error}`} />}
      {loading && !config && <Text type="secondary">加载中…</Text>}
      {config && (
        <>
          <Text type="secondary">
            当前 {config.sites.length} 个站点、{config.lives.length} 个直播组、
            {config.parses.length} 个解析器
          </Text>
          <pre
            data-testid="config-json"
            style={{
              background: "#f6f8fa",
              padding: 16,
              borderRadius: 8,
              maxHeight: 480,
              overflow: "auto",
              fontSize: 12,
              lineHeight: 1.6,
            }}
          >
            {JSON.stringify(config, null, 2)}
          </pre>
        </>
      )}
    </Card>
  );
}
