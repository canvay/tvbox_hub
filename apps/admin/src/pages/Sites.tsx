import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import type { LastCheckInfo, Site, SiteType } from "@tvbox-hub/shared";
import { HEALTH_STATUSES, SITE_TYPES, SITE_TYPE_LABELS } from "@tvbox-hub/shared";

interface HealthRecord {
  id: number;
  ok: boolean;
  latencyMs: number | null;
  reason: string | null;
  checkedAt: string;
}

const { Text } = Typography;

const HEALTH_LABELS: Record<string, { label: string; color: string }> = {
  unknown: { label: "未测", color: "default" },
  ok: { label: "可用", color: "green" },
  failed: { label: "失效", color: "red" },
};

const TYPE_COLORS: Record<SiteType, string> = {
  0: "purple",
  1: "blue",
  3: "orange",
  4: "cyan",
};

/** 类型筛选选项：全部 + 四种类型 */
const TYPE_OPTIONS = SITE_TYPES.map((t) => ({
  value: t,
  label: `${t} · ${SITE_TYPE_LABELS[t]}`,
}));

interface SiteFormValues {
  name: string;
  type: SiteType;
  url: string;
  portalUrl?: string;
  remark?: string;
  enabled: boolean;
}

export default function Sites() {
  const [items, setItems] = useState<Site[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<SiteType | undefined>();
  const [enabledFilter, setEnabledFilter] = useState<string | undefined>();
  const [healthFilter, setHealthFilter] = useState<string | undefined>();

  const [editing, setEditing] = useState<Site | null>(null);
  const [creating, setCreating] = useState(false);
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [recordsFor, setRecordsFor] = useState<Site | null>(null);
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [form] = Form.useForm<SiteFormValues>();
  const [messageApi, contextHolder] = message.useMessage();

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    if (typeFilter !== undefined) p.set("type", String(typeFilter));
    if (enabledFilter) p.set("enabled", enabledFilter);
    if (healthFilter) p.set("health", healthFilter);
    return p.toString();
  }, [search, typeFilter, enabledFilter, healthFilter]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/sites?${queryParams}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Site[] };
      setItems(body.items);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "加载站点列表失败");
    } finally {
      setLoading(false);
    }
  }, [queryParams, messageApi]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setCreating(true);
    form.setFieldsValue({ type: 1, enabled: true, name: "", url: "", portalUrl: "", remark: "" });
  }

  function openEdit(site: Site) {
    setEditing(site);
    setCreating(false);
    form.setFieldsValue({
      name: site.name,
      type: site.type,
      url: site.url,
      portalUrl: site.portalUrl ?? "",
      remark: site.remark ?? "",
      enabled: site.enabled,
    });
  }

  async function handleSave() {
    const values = await form.validateFields();
    const url = editing ? `/api/sites/${editing.id}` : "/api/sites";
    const res = await fetch(url, {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      messageApi.error(body.error ?? "保存失败");
      return;
    }
    messageApi.success(editing ? "站点已更新" : "站点已添加");
    setCreating(false);
    setEditing(null);
    await load();
  }

  async function handleDelete(site: Site) {
    const res = await fetch(`/api/sites/${site.id}`, { method: "DELETE" });
    if (!res.ok) {
      messageApi.error("删除失败");
      return;
    }
    messageApi.success("站点已删除");
    await load();
  }

  async function handleToggle(site: Site, enabled: boolean) {
    const res = await fetch(`/api/sites/${site.id}`, {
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

  /** 单站测活：完成后刷新列表并提示结果 */
  async function handleCheck(site: Site) {
    setCheckingId(site.id);
    try {
      const res = await fetch(`/api/sites/${site.id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        reason?: string;
        error?: string;
      };
      if (!res.ok) {
        messageApi.error(body.error ?? "测活失败");
        return;
      }
      if (body.ok) {
        messageApi.success(`${site.name}：可用（${body.latencyMs}ms）`);
      } else {
        messageApi.warning(`${site.name}：失效（${body.reason ?? "未知原因"}）`);
      }
      await load();
    } finally {
      setCheckingId(null);
    }
  }

  /** 全部测活：并行探测所有站点 */
  async function handleCheckAll() {
    setCheckingAll(true);
    try {
      const res = await fetch("/api/sites/check-all", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        checked?: number;
        results?: Array<{ name: string; ok: boolean; reason?: string }>;
        error?: string;
      };
      if (!res.ok) {
        messageApi.error(body.error ?? "全部测活失败");
        return;
      }
      const failed = (body.results ?? []).filter((r) => !r.ok);
      messageApi.success(
        `已测活 ${body.checked} 个站点，${(body.results ?? []).length - failed.length} 个可用` +
          (failed.length ? `，${failed.length} 个失效` : ""),
      );
      await load();
    } finally {
      setCheckingAll(false);
    }
  }

  /** 打开健康记录弹窗 */
  async function openRecords(site: Site) {
    setRecordsFor(site);
    setRecordsLoading(true);
    try {
      const res = await fetch(`/api/sites/${site.id}/health-records`);
      const body = (await res.json().catch(() => ({}))) as { items?: HealthRecord[] };
      setRecords(body.items ?? []);
    } finally {
      setRecordsLoading(false);
    }
  }

  const columns: ColumnsType<Site> = [
    { title: "名称", dataIndex: "name", width: 180 },
    {
      title: "类型",
      dataIndex: "type",
      width: 110,
      render: (t: SiteType) => (
        <Tag color={TYPE_COLORS[t]}>
          {t} · {SITE_TYPE_LABELS[t]}
        </Tag>
      ),
    },
    { title: "接口地址", dataIndex: "url", ellipsis: true },
    {
      title: "官网地址",
      dataIndex: "portalUrl",
      width: 150,
      ellipsis: true,
      render: (v: string | null) =>
        v ? (
          <a href={v} target="_blank" rel="noreferrer">
            {v.replace(/^https?:\/\//, "")}
          </a>
        ) : (
          "-"
        ),
    },
    {
      title: "最近测活",
      dataIndex: "lastCheck",
      width: 100,
      render: (v: LastCheckInfo | null) => {
        if (!v) return <Text type="secondary">从未测过</Text>;
        return <Text type="secondary" style={{ fontSize: 12 }}>{v.latencyMs !== null ? `${v.latencyMs}ms` : "-"}</Text>;
      },
    },
    {
      title: "健康",
      dataIndex: "healthStatus",
      width: 80,
      render: (h: string, record) => {
        const meta = HEALTH_LABELS[h] ?? HEALTH_LABELS.unknown!;
        return (
          <Tag
            color={meta.color}
            style={{ cursor: "pointer" }}
            onClick={() => void openRecords(record)}
          >
            {meta.label}
          </Tag>
        );
      },
    },
    {
      title: "启用",
      dataIndex: "enabled",
      width: 80,
      render: (v: boolean, record) => (
        <Switch checked={v} onChange={(next) => void handleToggle(record, next)} />
      ),
    },
    {
      title: "备注",
      dataIndex: "remark",
      width: 160,
      ellipsis: true,
      render: (v: string | null) => v ?? "-",
    },
    {
      title: "操作",
      width: 180,
      render: (_, record) => (
        <Space size={0}>
          <Button
            size="small"
            type="link"
            loading={checkingId === record.id}
            onClick={() => void handleCheck(record)}
          >
            测活
          </Button>
          <Button size="small" type="link" onClick={() => void openRecords(record)}>
            记录
          </Button>
          <Button size="small" type="link" onClick={() => openEdit(record)}>
            编辑
          </Button>
          <Popconfirm
            title="确认删除该站点？"
            onConfirm={() => void handleDelete(record)}
          >
            <Button size="small" type="link" danger>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Card
      title="站点管理"
      extra={
        <Space>
          <Button loading={checkingAll} onClick={() => void handleCheckAll()}>
            全部测活
          </Button>
          <Button type="primary" onClick={openCreate}>
            添加站点
          </Button>
        </Space>
      }
    >
      {contextHolder}
      <Space wrap style={{ marginBottom: 16 }}>
        <Input.Search
          allowClear
          placeholder="按名称搜索"
          style={{ width: 220 }}
          onSearch={setSearch}
        />
        <Select
          allowClear
          placeholder="类型"
          style={{ width: 150 }}
          options={TYPE_OPTIONS}
          value={typeFilter}
          onChange={setTypeFilter}
        />
        <Select
          allowClear
          placeholder="状态"
          style={{ width: 120 }}
          options={[
            { value: "true", label: "启用" },
            { value: "false", label: "停用" },
          ]}
          value={enabledFilter}
          onChange={setEnabledFilter}
        />
        <Select
          allowClear
          placeholder="健康"
          style={{ width: 120 }}
          options={HEALTH_STATUSES.map((h) => ({
            value: h,
            label: HEALTH_LABELS[h]!.label,
          }))}
          value={healthFilter}
          onChange={setHealthFilter}
        />
      </Space>
      <Table
        rowKey="id"
        columns={columns}
        dataSource={items}
        loading={loading}
        pagination={{ hideOnSinglePage: true, showTotal: (n) => `共 ${n} 个站点` }}
      />
      <Modal
        title={editing ? "编辑站点" : "添加站点"}
        open={creating || editing !== null}
        onOk={() => void handleSave()}
        onCancel={() => {
          setCreating(false);
          setEditing(null);
        }}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="name"
            label="名称"
            rules={[{ required: true, message: "请输入站点名称" }]}
          >
            <Input placeholder="如：示例采集站" maxLength={100} />
          </Form.Item>
          <Form.Item name="type" label="类型" rules={[{ required: true }]}>
            <Select options={TYPE_OPTIONS} />
          </Form.Item>
          <Form.Item
            name="url"
            label="接口地址"
            rules={[
              { required: true, message: "请输入接口地址" },
              {
                pattern: /^https?:\/\/.+/i,
                message: "必须是 http(s):// 开头的 URL",
              },
            ]}
          >
            <Input placeholder="https://example.com/api.php/provide/vod" />
          </Form.Item>
          <Form.Item
            name="portalUrl"
            label="官网地址"
            rules={[
              {
                pattern: /^https?:\/\/.+/i,
                message: "必须是 http(s):// 开头的 URL",
              },
            ]}
          >
            <Input placeholder="选填；如 https://example.com" />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input.TextArea placeholder="选填" maxLength={500} rows={2} />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        title={recordsFor ? `测活记录：${recordsFor.name}` : "测活记录"}
        open={recordsFor !== null}
        onCancel={() => setRecordsFor(null)}
        footer={null}
        width={560}
      >
        <Table
          rowKey="id"
          size="small"
          loading={recordsLoading}
          dataSource={records}
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
          columns={[
            {
              title: "时间",
              dataIndex: "checkedAt",
              render: (v: string) => new Date(v).toLocaleString("zh-CN"),
            },
            {
              title: "结果",
              dataIndex: "ok",
              width: 70,
              render: (ok: boolean) =>
                ok ? <Tag color="green">可用</Tag> : <Tag color="red">失效</Tag>,
            },
            {
              title: "延迟",
              dataIndex: "latencyMs",
              width: 90,
              render: (v: number | null) => (v === null ? "-" : `${v}ms`),
            },
            {
              title: "原因",
              dataIndex: "reason",
              ellipsis: true,
              render: (v: string | null) => v ?? "-",
            },
          ]}
        />
      </Modal>
    </Card>
  );
}
