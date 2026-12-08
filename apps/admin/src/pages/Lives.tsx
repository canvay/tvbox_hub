import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Form,
  Input,
  List,
  Modal,
  Popconfirm,
  Row,
  Space,
  Switch,
  Tag,
  Typography,
  message,
} from "antd";
import type { LiveGroup } from "@tvbox-hub/shared";

const { Text, Paragraph } = Typography;

interface LiveChannel {
  id: number;
  name: string;
  urls: string[];
  enabled: boolean;
}

interface LiveGroupLocal {
  id: number;
  name: string;
  enabled: boolean;
  channels: LiveChannel[];
}

/**
 * 直播源管理：分组/频道维护 + txt 导入导出。
 * 启用的分组与频道输出到 /api/config/live.txt（TVBox lives 指向它）。
 */
export default function Lives() {
  const [groups, setGroups] = useState<LiveGroupLocal[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  /* 分组弹窗 */
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<LiveGroupLocal | null>(null);
  const [groupForm] = Form.useForm<{ name: string }>();

  /* 频道弹窗 */
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<LiveChannel | null>(null);
  const [channelForm] = Form.useForm<{ name: string; urlsText: string }>();

  /* txt 导入/导出弹窗 */
  const [txtModalOpen, setTxtModalOpen] = useState(false);
  const [txtMode, setTxtMode] = useState<"import" | "export">("import");
  const [importText, setImportText] = useState("");
  const [importingTxt, setImportingTxt] = useState(false);
  const [exportText, setExportText] = useState("");

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/lives");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: LiveGroupLocal[] };
      setGroups(body.items);
      // 保持当前选中分组；若被删则回落到第一个
      setActiveGroupId((prev) =>
        prev !== null && body.items.some((g) => g.id === prev)
          ? prev
          : (body.items[0]?.id ?? null),
      );
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "加载直播源失败");
    } finally {
      setLoading(false);
    }
  }, [messageApi]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSaveGroup() {
    const { name } = await groupForm.validateFields();
    const url = editingGroup ? `/api/lives/${editingGroup.id}` : "/api/lives";
    const res = await fetch(url, {
      method: editingGroup ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      messageApi.error(body.error ?? "保存失败");
      return;
    }
    messageApi.success(editingGroup ? "分组已更新" : "分组已添加");
    setGroupModalOpen(false);
    setEditingGroup(null);
    await load();
  }

  async function handleToggleGroup(group: LiveGroupLocal, enabled: boolean) {
    const res = await fetch(`/api/lives/${group.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    if (!res.ok) {
      messageApi.error("操作失败");
      return;
    }
    await load();
  }

  async function handleDeleteGroup(group: LiveGroupLocal) {
    const res = await fetch(`/api/lives/${group.id}`, { method: "DELETE" });
    if (!res.ok) {
      messageApi.error("删除失败");
      return;
    }
    messageApi.success("分组已删除");
    await load();
  }

  function openChannelModal(channel: LiveChannel | null) {
    setEditingChannel(channel);
    channelForm.setFieldsValue({
      name: channel?.name ?? "",
      urlsText: channel?.urls.join("\n") ?? "",
    });
    setChannelModalOpen(true);
  }

  async function handleSaveChannel() {
    const { name, urlsText } = await channelForm.validateFields();
    const urls = urlsText
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter(Boolean);
    if (!activeGroupId) return;
    const url = editingChannel
      ? `/api/lives/channels/${editingChannel.id}`
      : `/api/lives/${activeGroupId}/channels`;
    const res = await fetch(url, {
      method: editingChannel ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, urls }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      messageApi.error(body.error ?? "保存失败");
      return;
    }
    messageApi.success(editingChannel ? "频道已更新" : "频道已添加");
    setChannelModalOpen(false);
    setEditingChannel(null);
    await load();
  }

  async function handleToggleChannel(channel: LiveChannel, enabled: boolean) {
    if (!activeGroupId) return;
    const res = await fetch(`/api/lives/channels/${channel.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    if (!res.ok) {
      messageApi.error("操作失败");
      return;
    }
    await load();
  }

  async function handleDeleteChannel(channel: LiveChannel) {
    const res = await fetch(`/api/lives/channels/${channel.id}`, { method: "DELETE" });
    if (!res.ok) {
      messageApi.error("删除失败");
      return;
    }
    messageApi.success("频道已删除");
    await load();
  }

  function openImport() {
    setTxtMode("import");
    setImportText("");
    setTxtModalOpen(true);
  }

  async function openExport() {
    const res = await fetch("/api/lives/export-txt");
    setExportText(await res.text());
    setTxtMode("export");
    setTxtModalOpen(true);
  }

  async function handleImportTxt() {
    setImportingTxt(true);
    try {
      const res = await fetch("/api/lives/import-txt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: importText }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        groupsCreated?: number;
        channelsCreated?: number;
        urlsMerged?: number;
        warnings?: string[];
        error?: string;
      };
      if (!res.ok) {
        messageApi.error(body.error ?? "导入失败");
        return;
      }
      messageApi.success(
        `导入完成：新建 ${body.groupsCreated} 个分组、${body.channelsCreated} 个频道` +
          (body.urlsMerged ? `，合并 ${body.urlsMerged} 路地址` : "") +
          (body.warnings?.length ? `；${body.warnings.length} 行跳过` : ""),
      );
      setTxtModalOpen(false);
      await load();
    } finally {
      setImportingTxt(false);
    }
  }

  return (
    <Card
      title="直播源"
      extra={
        <Space>
          <Button onClick={openImport}>导入 TXT</Button>
          <Button onClick={() => void openExport()}>导出 TXT</Button>
          <Button
            type="primary"
            onClick={() => {
              setEditingGroup(null);
              groupForm.setFieldsValue({ name: "" });
              setGroupModalOpen(true);
            }}
          >
            添加分组
          </Button>
        </Space>
      }
    >
      {contextHolder}
      <Alert
        type="info"
        showIcon
        message="启用的分组与频道会输出到直播地址（repo.json 的 lives 自动指向它），停用的仅保留数据。"
        style={{ marginBottom: 16 }}
      />
      <Row gutter={16}>
        <Col span={7}>
          <List
            loading={loading}
            dataSource={groups}
            locale={{ emptyText: "还没有分组" }}
            renderItem={(g) => (
              <List.Item
                style={{
                  cursor: "pointer",
                  background: g.id === activeGroupId ? "#e6f4ff" : undefined,
                  paddingInline: 12,
                  borderRadius: 6,
                }}
                onClick={() => setActiveGroupId(g.id)}
                actions={[
                  <Switch
                    key="sw"
                    size="small"
                    checked={g.enabled}
                    onClick={(_, e) => {
                      e.stopPropagation();
                      void handleToggleGroup(g, !g.enabled);
                    }}
                  />,
                  <Popconfirm
                    key="del"
                    title="删除分组及其全部频道？"
                    onConfirm={(e) => {
                      e?.stopPropagation();
                      void handleDeleteGroup(g);
                    }}
                    onCancel={(e) => e?.stopPropagation()}
                  >
                    <Button
                      size="small"
                      type="link"
                      danger
                      onClick={(e) => e.stopPropagation()}
                    >
                      删除
                    </Button>
                  </Popconfirm>,
                ]}
              >
                <List.Item.Meta
                  title={
                    <span>
                      {g.name}{" "}
                      {!g.enabled && <Tag color="default">已停用</Tag>}
                      <Text type="secondary" style={{ fontWeight: 400 }}>
                        {" "}
                        {g.channels.length} 个频道
                      </Text>
                    </span>
                  }
                />
              </List.Item>
            )}
          />
        </Col>
        <Col span={17}>
          {activeGroup ? (
            <Card
              size="small"
              title={`频道：${activeGroup.name}`}
              extra={
                <Button
                  size="small"
                  onClick={() => openChannelModal(null)}
                >
                  添加频道
                </Button>
              }
            >
              <List
                dataSource={activeGroup.channels}
                locale={{ emptyText: "该分组还没有频道" }}
                renderItem={(ch) => (
                  <List.Item
                    actions={[
                      <Switch
                        key="sw"
                        size="small"
                        checked={ch.enabled}
                        onChange={(v) => void handleToggleChannel(ch, v)}
                      />,
                      <Button key="edit" size="small" type="link" onClick={() => openChannelModal(ch)}>
                        编辑
                      </Button>,
                      <Popconfirm key="del" title="删除该频道？" onConfirm={() => void handleDeleteChannel(ch)}>
                        <Button size="small" type="link" danger>
                          删除
                        </Button>
                      </Popconfirm>,
                    ]}
                  >
                    <List.Item.Meta
                      title={
                        <span>
                          {ch.name} {!ch.enabled && <Tag color="default">已停用</Tag>}
                        </span>
                      }
                      description={
                        <Paragraph style={{ marginBottom: 0 }} ellipsis={{ rows: 1 }}>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            {ch.urls.length} 路地址：{ch.urls.join("  |  ")}
                          </Text>
                        </Paragraph>
                      }
                    />
                  </List.Item>
                )}
              />
            </Card>
          ) : (
            <Card size="small">
              <Text type="secondary">选择左侧分组，或先添加分组</Text>
            </Card>
          )}
        </Col>
      </Row>

      {/* 分组弹窗 */}
      <Modal
        title={editingGroup ? "编辑分组" : "添加分组"}
        open={groupModalOpen}
        onOk={() => void handleSaveGroup()}
        onCancel={() => {
          setGroupModalOpen(false);
          setEditingGroup(null);
        }}
        destroyOnHidden
      >
        <Form form={groupForm} layout="vertical">
          <Form.Item name="name" label="分组名称" rules={[{ required: true, message: "请输入分组名称" }]}>
            <Input placeholder="如：央视频道" maxLength={50} />
          </Form.Item>
        </Form>
      </Modal>

      {/* 频道弹窗 */}
      <Modal
        title={editingChannel ? "编辑频道" : "添加频道"}
        open={channelModalOpen}
        onOk={() => void handleSaveChannel()}
        onCancel={() => {
          setChannelModalOpen(false);
          setEditingChannel(null);
        }}
        destroyOnHidden
      >
        <Form form={channelForm} layout="vertical">
          <Form.Item name="name" label="频道名称" rules={[{ required: true, message: "请输入频道名称" }]}>
            <Input placeholder="如：CCTV-1" maxLength={50} />
          </Form.Item>
          <Form.Item
            name="urlsText"
            label="播放地址（每行一路，多路容错自动切换）"
            rules={[{ required: true, message: "请至少输入一个地址" }]}
          >
            <Input.TextArea rows={4} placeholder={"http://a.example.com/cctv1.m3u8\nhttp://b.example.com/cctv1.m3u8"} />
          </Form.Item>
        </Form>
      </Modal>

      {/* txt 导入/导出弹窗 */}
      <Modal
        title={txtMode === "import" ? "导入直播源 TXT" : "导出直播源 TXT"}
        open={txtModalOpen}
        onCancel={() => setTxtModalOpen(false)}
        footer={
          txtMode === "import" ? (
            <Space>
              <Button onClick={() => setTxtModalOpen(false)}>取消</Button>
              <Button type="primary" loading={importingTxt} onClick={() => void handleImportTxt()}>
                导入
              </Button>
            </Space>
          ) : null
        }
        width={640}
      >
        {txtMode === "import" ? (
          <>
            <Alert
              type="info"
              showIcon
              message="txt 格式：分组行「分组名,#genre#」，频道行「频道名,地址1#地址2」。同名分组归并、同频道地址合并。"
              style={{ marginBottom: 12 }}
            />
            <Input.TextArea
              rows={12}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={"央视频道,#genre#\nCCTV-1,http://a.example.com/cctv1.m3u8"}
            />
          </>
        ) : (
          <>
            <Paragraph copyable={{ text: exportText }}>
              <Text type="secondary">点击图标复制全部内容（含停用的分组/频道）</Text>
            </Paragraph>
            <pre
              style={{
                background: "#f6f8fa",
                padding: 16,
                borderRadius: 8,
                maxHeight: 420,
                overflow: "auto",
                fontSize: 12,
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {exportText}
            </pre>
          </>
        )}
      </Modal>
    </Card>
  );
}
