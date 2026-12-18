import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  notify,
  PageHeader,
  StateEmpty,
  ConfirmDialog,
} from "@/components/common";
import {
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Parse, ParseType } from "@tvbox-hub/shared";
import { PARSE_TYPES, PARSE_TYPE_LABELS } from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ExternalLink } from "@/components/external-link";

const TYPE_OPTIONS = PARSE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${PARSE_TYPE_LABELS[t]}`,
}));

interface ParseFormState {
  name: string;
  type: string;
  url: string;
}

const EMPTY_FORM: ParseFormState = { name: "", type: "0", url: "" };

/** 解析器管理：加入方案的解析器进入 repo.json 的 parses 输出 */
function ParsesPage() {
  const [items, setItems] = useState<Parse[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Parse | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ParseFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Parse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/parses");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Parse[] };
      setItems(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载解析器列表失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(parse: Parse) {
    setEditing(parse);
    setForm({ name: parse.name, type: String(parse.type), url: parse.url });
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError("请输入解析器名称");
      return;
    }
    if (!form.url.trim()) {
      setFormError("请输入解析地址");
      return;
    }
    const url = editing ? `/api/parses/${editing.id}` : "/api/parses";
    const res = await fetch(url, {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: form.name.trim(), type: Number(form.type), url: form.url.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setFormError(body.error ?? "保存失败");
      return;
    }
    notify.success(editing ? "解析器已更新" : "解析器已添加");
    setFormOpen(false);
    setEditing(null);
    await load();
  }

  async function handleDelete(parse: Parse) {
    const res = await fetch(`/api/parses/${parse.id}`, { method: "DELETE" });
    if (!res.ok) {
      notify.error("删除失败");
      return;
    }
    notify.success("解析器已删除");
    await load();
  }

  const columns: ColumnDef<Parse>[] = [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="名称" />,
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      meta: { label: "名称" },
    },
    {
      accessorKey: "type",
      header: ({ column }) => <DataTableColumnHeader column={column} title="类型" />,
      cell: ({ row }) => (
        <Badge variant="outline">
          {row.original.type} · {PARSE_TYPE_LABELS[row.original.type]}
        </Badge>
      ),
      meta: { label: "类型" },
    },
    {
      accessorKey: "url",
      header: "解析地址",
      cell: ({ row }) => <ExternalLink href={row.original.url} className="text-muted-foreground" />,
      meta: { label: "解析地址", tdClassName: "max-w-80 truncate font-mono text-xs text-muted-foreground" },
    },
    {
      id: "actions",
      header: "操作",
      cell: ({ row }) => (
        <DataTableRowActions
          label={`操作 ${row.original.name}`}
          actions={[
            { label: "编辑", icon: Pencil, onSelect: () => openEdit(row.original) },
            {
              label: "删除",
              icon: Trash2,
              destructive: true,
              onSelect: () => setDeleteTarget(row.original),
            },
          ]}
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({ data: items, columns, getRowId: (p) => String(p.id) });

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="解析"
        actions={
          <Button onClick={openCreate}>
            <Plus />
            添加解析器
          </Button>
        }
      />
      <DataTableView
        table={table}
        loading={loading}
        toolbar={<DataTableToolbar table={table} />}
        empty={<StateEmpty description="还没有解析器——点右上角「添加解析器」" />}
      />

      {/* 新增 / 编辑弹窗 */}
      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑解析器" : "添加解析器"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-name">名称</Label>
              <Input
                id="parse-name"
                placeholder="如：Json并发"
                maxLength={50}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-type">类型</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger id="parse-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-url">解析地址</Label>
              <Input
                id="parse-url"
                placeholder="http(s) 地址；聚合解析可填 Serial / Demo"
                maxLength={200}
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
              {formError && <p className="text-xs text-danger">{formError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                取消
              </Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除该解析器？"
        description={`删除后${deleteTarget ? `「${deleteTarget.name}」` : ""}将从所有方案成员中移除。`}
        onConfirm={() => {
          if (deleteTarget) void handleDelete(deleteTarget);
        }}
      />
    </div>
  );
}


export default function Parses() {
  return (
    <PageShell>
      <ParsesPage />
    </PageShell>
  );
}
