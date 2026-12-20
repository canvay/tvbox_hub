import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog, notify, PageHeader, StateEmpty } from "@/components/common";
import {
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
  columnWidth,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Activity, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import type { ExternalConfig } from "@tvbox-hub/shared";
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
import { ExternalLink } from "@/components/external-link";
import ExternalConfigDetail from "@/pages/ExternalConfigDetail";

const URL_PATTERN = /^https?:\/\/.+/i;

interface SourceFormState {
  name: string;
  url: string;
  remark: string;
}

const EMPTY_SOURCE_FORM: SourceFormState = { name: "", url: "", remark: "" };

/* ---------------- 外部配置源页 ---------------- */

function ExternalConfigsPage({
  routeParam,
  onTitleChange,
}: {
  routeParam?: string;
  onTitleChange: (title: string | null) => void;
}) {
  const [items, setItems] = useState<ExternalConfig[]>([]);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExternalConfig | null>(null);
  const [form, setForm] = useState<SourceFormState>(EMPTY_SOURCE_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExternalConfig | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);

  const columns: ColumnDef<ExternalConfig>[] = [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="名称" />,
      cell: ({ row }) => row.original.name,
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate font-medium" },
    },
    {
      accessorKey: "url",
      header: "配置地址",
      cell: ({ row }) => <ExternalLink href={row.original.url} className="text-muted-foreground" />,
      meta: {
        label: "配置地址",
        className: columnWidth.address,
        tdClassName: "truncate font-mono text-xs text-muted-foreground",
      },
    },
    {
      id: "health",
      header: "健康状况",
      cell: ({ row }) => renderLastCheck(row.original),
      meta: { label: "健康状况", className: columnWidth.compact },
    },
    {
      id: "siteCount",
      accessorFn: (rec) => rec.lastCheckSiteCount ?? -1,
      header: ({ column }) => <DataTableColumnHeader column={column} title="站点数" />,
      cell: ({ row }) => (
        <span className="tabular-nums text-muted-foreground">
          {row.original.lastCheckSiteCount ?? "-"}
        </span>
      ),
      meta: { label: "站点数", className: columnWidth.short },
    },
    {
      accessorKey: "remark",
      header: "备注",
      cell: ({ row }) => row.original.remark ?? "-",
      meta: {
        label: "备注",
        className: columnWidth.remark,
        tdClassName: "truncate text-muted-foreground",
      },
    },
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => {
        const rec = row.original;
        return (
          <DataTableRowActions
            label={`操作 ${rec.name}`}
            actions={[
              {
                label: "查看详情",
                icon: Eye,
                onSelect: () => {
                  window.location.hash = `#/external/${rec.id}`;
                },
              },
              {
                label: "检测",
                icon: Activity,
                disabled: checkingId === rec.id,
                onSelect: () => void handleCheck(rec),
              },
              { label: "编辑", icon: Pencil, onSelect: () => openEdit(rec) },
              {
                label: "删除",
                icon: Trash2,
                destructive: true,
                onSelect: () => setDeleteTarget(rec),
              },
            ]}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({ data: items, columns, getRowId: (rec) => String(rec.id) });

  const load = useCallback(async () => {
    const res = await fetch("/api/external-configs");
    if (res.ok) {
      const body = (await res.json()) as { items: ExternalConfig[] };
      setItems(body.items);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_SOURCE_FORM);
    setFormOpen(true);
  }

  function openEdit(rec: ExternalConfig) {
    setEditing(rec);
    setForm({ name: rec.name, url: rec.url, remark: rec.remark ?? "" });
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !URL_PATTERN.test(form.url.trim())) {
      notify.error("名称不能为空，地址必须是 http(s):// 开头的 URL");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(
        editing ? `/api/external-configs/${editing.id}` : "/api/external-configs",
        {
          method: editing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name.trim(),
            url: form.url.trim(),
            remark: form.remark.trim() || undefined,
          }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        hasConfigJson?: boolean;
      };
      if (!res.ok) {
        notify.error(body.error ?? "保存失败");
        return;
      }
      notify.success(editing ? "外部数据源已更新" : "外部数据源已添加");
      if (!editing && body.hasConfigJson === false) {
        notify.warning("配置拉取失败，可稍后点「重新拉取」获取");
      }
      setFormOpen(false);
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(rec: ExternalConfig) {
    const res = await fetch(`/api/external-configs/${rec.id}`, { method: "DELETE" });
    if (!res.ok) {
      notify.error("删除失败");
      return;
    }
    notify.success("外部数据源已删除");
    await load();
  }

  /** 地址级检测：写回记录并刷新行 */
  async function handleCheck(rec: ExternalConfig) {
    setCheckingId(rec.id);
    try {
      const res = await fetch(`/api/external-configs/${rec.id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        siteCount?: number | null;
        reason?: string | null;
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "检测失败");
        return;
      }
      if (body.ok) {
        notify.success(`${rec.name}：可达，解析出 ${body.siteCount ?? 0} 个站点`);
      } else {
        notify.warning(`${rec.name}：失败（${body.reason ?? "未知原因"}）`);
      }
      await load();
    } finally {
      setCheckingId(null);
    }
  }

  function renderLastCheck(rec: ExternalConfig) {
    if (rec.lastCheckStatus === "unknown") {
      return <span className="text-xs text-subtle">未测</span>;
    }
    const ok = rec.lastCheckStatus === "ok";
    const latency = rec.lastCheckLatencyMs == null ? "" : `${rec.lastCheckLatencyMs}ms`;
    return (
      <div className="flex items-center gap-2">
        <Badge variant={ok ? "ok" : "danger"} className="w-fit">
          {ok ? "可达" : "失败"}
        </Badge>
        {latency && (
          <span className="text-xs text-muted-foreground whitespace-nowrap">{latency}</span>
        )}
      </div>
    );
  }

  /* 详情页（整页替换列表视图）：#/external/:id */
  if (routeParam && /^\d+$/.test(routeParam)) {
    return (
      <ExternalConfigDetail
        id={Number(routeParam)}
        onTitleChange={onTitleChange}
        onBack={() => {
          window.location.hash = "#/external";
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="外部数据源"
        description="保存 TVBox 配置地址，可随时检测、解析、挑站点导入；不被接口方案引用。"
        actions={
          <Button onClick={openCreate}>
            <Plus />
            添加
          </Button>
        }
      />
      <DataTableView
        table={table}
        loading={loading}
        toolbar={<DataTableToolbar table={table} />}
        empty={<StateEmpty description="还没有外部数据源——点右上角「添加」" />}
      />

      {/* 新增 / 编辑弹窗 */}
      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑外部数据源" : "新增外部数据源"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ext-name">名称</Label>
              <Input
                id="ext-name"
                placeholder="如：儿童模式源"
                maxLength={50}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ext-url">配置地址</Label>
              <Input
                id="ext-url"
                placeholder="https://example.com/config.json"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ext-remark">备注</Label>
              <Input
                id="ext-remark"
                placeholder="选填"
                maxLength={200}
                value={form.remark}
                onChange={(e) => setForm({ ...form, remark: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={saving}>
                确定
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除该外部数据源？"
        description={<>删除后「{deleteTarget?.name}」不再出现在列表中；已导入的站点不受影响。</>}
        onConfirm={() => void handleDelete(deleteTarget!)}
      />
    </div>
  );
}

export default function ExternalConfigs(props: ComponentProps<typeof ExternalConfigsPage>) {
  return (
    <PageShell>
      <ExternalConfigsPage {...props} />
    </PageShell>
  );
}
