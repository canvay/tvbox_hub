import { useCallback, useEffect, useState } from "react";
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
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import type { Parse, ParseType } from "@tvbox-hub/shared";
import { PARSE_TYPES, PARSE_TYPE_LABELS } from "@tvbox-hub/shared";

const TYPE_COLORS: Record<ParseType, string> = {
  0: "blue",
  1: "cyan",
  2: "purple",
  3: "orange",
  4: "geekblue",
};

const TYPE_OPTIONS = PARSE_TYPES.map((t) => ({
  value: t,
  label: `${t} · ${PARSE_TYPE_LABELS[t]}`,
}));

interface ParseFormValues {
  name: string;
  type: ParseType;
  url: string;
}

/** 解析器管理：启用的解析器进入 repo.json 的 parses 输出 */
export default function Parses() {
  const [items, setItems] = useState<Parse[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Parse | null>(null);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm<ParseFormValues>();
  const [messageApi, contextHolder] = message.useMessage();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/parses");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Parse[] };
      setItems(body.items);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "加载解析器列表失败");
    } finally {
      setLoading(false);
    }
  }, [messageApi]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setCreating(true);
    form.setFieldsValue({ type: 0, name: "", url: "" });
  }

  function openEdit(parse: Parse) {
    setEditing(parse);
    setCreating(false);
    form.setFieldsValue({ name: parse.name, type: parse.type, url: parse.url });
  }

  async function handleSave() {
    const values = await form.validateFields();
    const url = editing ? `/api/parses/${editing.id}` : "/api/parses";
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
    messageApi.success(editing ? "解析器已更新" : "解析器已添加");
    setCreating(false);
    setEditing(null);
    await load();
  }

  async function handleToggle(parse: Parse, enabled: boolean) {
    const res = await fetch(`/api/parses/${parse.id}`, {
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

  async function handleDelete(parse: Parse) {
    const res = await fetch(`/api/parses/${parse.id}`, { method: "DELETE" });
    if (!res.ok) {
      messageApi.error("删除失败");
      return;
    }
    messageApi.success("解析器已删除");
    await load();
  }

  const columns: ColumnsType<Parse> = [
    { title: "名称", dataIndex: "name", width: 200 },
    {
      title: "类型",
      dataIndex: "type",
      width: 160,
      render: (t: ParseType) => (
        <Tag color={TYPE_COLORS[t]}>
          {t} · {PARSE_TYPE_LABELS[t]}
        </Tag>
      ),
    },
    { title: "解析地址", dataIndex: "url", ellipsis: true },
    {
      title: "启用",
      dataIndex: "enabled",
      width: 80,
      render: (v: boolean, record) => (
        <Switch checked={v} onChange={(next) => void handleToggle(record, next)} />
      ),
    },
    {
      title: "操作",
      width: 130,
      render: (_, record) => (
        <Space>
          <Button size="small" type="link" onClick={() => openEdit(record)}>
            编辑
          </Button>
          <Popconfirm title="确认删除该解析器？" onConfirm={() => void handleDelete(record)}>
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
      title="解析器"
      extra={
        <Button type="primary" onClick={openCreate}>
          添加解析器
        </Button>
      }
    >
      {contextHolder}
      <Table
        rowKey="id"
        columns={columns}
        dataSource={items}
        loading={loading}
        pagination={{ hideOnSinglePage: true, showTotal: (n) => `共 ${n} 个解析器` }}
      />
      <Modal
        title={editing ? "编辑解析器" : "添加解析器"}
        open={creating || editing !== null}
        onOk={() => void handleSave()}
        onCancel={() => {
          setCreating(false);
          setEditing(null);
        }}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="名称" rules={[{ required: true, message: "请输入解析器名称" }]}>
            <Input placeholder="如：Json并发" maxLength={50} />
          </Form.Item>
          <Form.Item name="type" label="类型" rules={[{ required: true }]}>
            <Select options={TYPE_OPTIONS} />
          </Form.Item>
          <Form.Item name="url" label="解析地址" rules={[{ required: true, message: "请输入解析地址" }]}>
            <Input placeholder="http(s) 地址；聚合解析可填 Serial / Demo" maxLength={200} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
