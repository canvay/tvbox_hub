import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Modal, Popconfirm, Space, Table, Tag, Typography, message } from "antd";
import type { TvboxRepoConfig } from "@tvbox-hub/shared";

const { Text } = Typography;

interface VersionMeta {
  id: number;
  createdAt: string;
  siteCount: number;
}

interface VersionDetail extends VersionMeta {
  config: TvboxRepoConfig;
}

/** 配置版本历史与回滚（动态服务模式：回滚恢复快照时刻的站点启停集合） */
export default function Versions() {
  const [items, setItems] = useState<VersionMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/config-versions");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: VersionMeta[] };
      setItems(body.items);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "加载版本列表失败");
    } finally {
      setLoading(false);
    }
  }, [messageApi]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await fetch("/api/config-versions/generate", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { siteCount?: number; error?: string };
      if (!res.ok) {
        messageApi.error(body.error ?? "生成版本失败");
        return;
      }
      messageApi.success(`已生成版本（${body.siteCount} 个站点）`);
      await load();
    } finally {
      setGenerating(false);
    }
  }

  async function openDetail(id: number) {
    const res = await fetch(`/api/config-versions/${id}`);
    if (!res.ok) {
      messageApi.error("版本内容加载失败");
      return;
    }
    setDetail((await res.json()) as VersionDetail);
  }

  async function handleRollback(id: number) {
    const res = await fetch(`/api/config-versions/${id}/rollback`, { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as {
      enabled?: number;
      disabled?: number;
      missingIds?: number[];
      error?: string;
    };
    if (!res.ok) {
      messageApi.error(body.error ?? "回滚失败");
      return;
    }
    messageApi.success(
      `已回滚：启用 ${body.enabled} 个、停用 ${body.disabled} 个` +
        (body.missingIds?.length ? `；${body.missingIds.length} 个站点已被删除无法恢复` : ""),
    );
    await load();
  }

  return (
    <Card
      title="配置版本"
      extra={
        <Button type="primary" loading={generating} onClick={() => void handleGenerate()}>
          生成版本
        </Button>
      }
    >
      {contextHolder}
      <Alert
        type="info"
        showIcon
        message="「生成版本」把当前启用的站点集合存为快照；「回滚」恢复到快照时刻的启停状态（回滚前会自动保存当前状态，可撤销回滚）。配置本身实时生效，版本仅作存档与恢复。"
        style={{ marginBottom: 16 }}
      />
      <Table
        rowKey="id"
        loading={loading}
        dataSource={items}
        pagination={{ hideOnSinglePage: true }}
        locale={{ emptyText: "还没有版本——点右上角「生成版本」保存当前配置" }}
        columns={[
          { title: "版本", dataIndex: "id", width: 90, render: (v: number) => `#${v}` },
          {
            title: "创建时间",
            dataIndex: "createdAt",
            render: (v: string) => new Date(v).toLocaleString("zh-CN"),
          },
          {
            title: "站点数",
            dataIndex: "siteCount",
            width: 90,
            render: (v: number) => <Tag>{v}</Tag>,
          },
          {
            title: "操作",
            width: 160,
            render: (_, record) => (
              <Space>
                <Button size="small" type="link" onClick={() => void openDetail(record.id)}>
                  查看
                </Button>
                <Popconfirm
                  title="回滚到该版本的站点启停状态？"
                  description="当前状态会先自动保存为新版本"
                  onConfirm={() => void handleRollback(record.id)}
                >
                  <Button size="small" type="link">
                    回滚
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={detail ? `版本 #${detail.id} 的配置内容` : ""}
        open={detail !== null}
        onCancel={() => setDetail(null)}
        footer={null}
        width={640}
      >
        {detail && (
          <>
            <Text type="secondary">
              {new Date(detail.createdAt).toLocaleString("zh-CN")} · {detail.siteCount} 个站点
            </Text>
            <pre
              data-testid="version-json"
              style={{
                background: "#f6f8fa",
                padding: 16,
                borderRadius: 8,
                maxHeight: 420,
                overflow: "auto",
                fontSize: 12,
                lineHeight: 1.6,
              }}
            >
              {JSON.stringify(detail.config, null, 2)}
            </pre>
          </>
        )}
      </Modal>
    </Card>
  );
}
