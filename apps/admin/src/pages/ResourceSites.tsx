import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConfirmDialog, notify, PageHeader, StateEmpty } from "@/components/common";
import {
  DataTableBulkActions,
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
  columnWidth,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Activity, Eye, Pencil, Plus, Trash2, Zap } from "lucide-react";
import type { ResourceSite, ResourceSiteDetail, Site } from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Textarea } from "@/components/ui/textarea";
import { ExternalLink } from "@/components/external-link";
import { ResourceSiteDetailDialog } from "@/components/resource-site-detail-dialog";
import { SiteIcon } from "@/components/site-icon";

interface HealthRecord {
  id: number;
  ok: boolean;
  latencyMs: number | null;
  reason: string | null;
  checkedAt: string;
}

const HEALTH_LABELS: Record<string, { label: string; variant: "default" | "ok" | "danger" }> = {
  unknown: { label: "未测", variant: "default" },
  ok: { label: "可用", variant: "ok" },
  failed: { label: "失效", variant: "danger" },
};

interface FormState {
  host: string;
  name: string;
  remark: string;
  defaultInterfaceId: string;
}

const EMPTY_FORM: FormState = { host: "", name: "", remark: "", defaultInterfaceId: "" };
const HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;

function ResourceSitesPage() {
  const [items, setItems] = useState<ResourceSite[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [healthFilter, setHealthFilter] = useState("all");
  const [editing, setEditing] = useState<ResourceSite | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ResourceSite | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [batchChecking, setBatchChecking] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [recordsFor, setRecordsFor] = useState<ResourceSite | null>(null);
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [detailSiteId, setDetailSiteId] = useState<number | null>(null);
  const [editInterfaces, setEditInterfaces] = useState<Site[]>([]);
  const [editInterfacesLoading, setEditInterfacesLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (healthFilter !== "all") params.set("health", healthFilter);
      const res = await fetch(`/api/resource-sites?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: ResourceSite[] };
      setItems(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载站点列表失败");
    } finally {
      setLoading(false);
    }
  }, [search, healthFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setEditInterfaces([]);
    setFormOpen(true);
  }

  async function openEdit(site: ResourceSite) {
    setEditing(site);
    setForm({
      host: site.host,
      name: site.name,
      remark: site.remark ?? "",
      defaultInterfaceId: site.defaultInterfaceId ? String(site.defaultInterfaceId) : "",
    });
    setFormErrors({});
    setFormOpen(true);
    setEditInterfaces([]);
    setEditInterfacesLoading(true);
    try {
      const res = await fetch(`/api/resource-sites/${site.id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as ResourceSiteDetail;
      setEditInterfaces(body.interfaces);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载站点接口失败");
    } finally {
      setEditInterfacesLoading(false);
    }
  }

  function validateForm(): boolean {
    const errors: typeof formErrors = {};
    const host = form.host.trim().toLowerCase();
    if (!host) errors.host = "请输入 host";
    else if (!HOST_PATTERN.test(host)) errors.host = "host 必须是域名[:端口]格式";
    if (!form.name.trim()) errors.name = "请输入站点名称";
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!validateForm()) return;
    setSaving(true);
    try {
      const res = await fetch(
        editing ? `/api/resource-sites/${editing.id}` : "/api/resource-sites",
        {
          method: editing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            host: form.host.trim(),
            name: form.name.trim(),
            remark: form.remark.trim() || undefined,
            ...(editing
              ? {
                  defaultInterfaceId: form.defaultInterfaceId
                    ? Number(form.defaultInterfaceId)
                    : null,
                }
              : {}),
          }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        notify.error(body.error ?? "保存失败");
        return;
      }
      notify.success(editing ? "站点已更新" : "站点已添加");
      setFormOpen(false);
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/resource-sites/${deleteTarget.id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      notify.error(body.error ?? "删除失败");
      return;
    }
    notify.success("站点已删除，其下接口已解除关联");
    setDeleteTarget(null);
    await load();
  }

  async function handleCheck(site: ResourceSite) {
    setCheckingId(site.id);
    try {
      const res = await fetch(`/api/resource-sites/${site.id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        reason?: string;
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "检测失败");
        return;
      }
      if (body.ok) notify.success(`${site.name}：可用（${body.latencyMs}ms）`);
      else notify.warning(`${site.name}：失效（${body.reason ?? "未知原因"}）`);
      await load();
    } finally {
      setCheckingId(null);
    }
  }

  function selectedIds(): number[] {
    return table.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
  }

  async function handleBatchCheck() {
    const ids = selectedIds();
    if (ids.length === 0) return;
    setBatchChecking(true);
    try {
      const res = await fetch("/api/resource-sites/batch/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        checked?: number;
        missing?: number;
        results?: Array<{ ok: boolean }>;
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "检测失败");
        return;
      }
      const ok = (body.results ?? []).filter((r) => r.ok).length;
      notify.success(
        `已检测 ${body.checked ?? 0} 个站点：${ok} 可用` +
          (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      await load();
    } finally {
      setBatchChecking(false);
    }
  }

  async function handleBatchDelete() {
    const ids = selectedIds();
    if (ids.length === 0) return;
    setBatchDeleting(true);
    try {
      const res = await fetch("/api/resource-sites/batch/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        deleted?: number;
        missing?: number;
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "批量删除失败");
        return;
      }
      notify.success(
        `已删除 ${body.deleted ?? 0} 个站点` + (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      setBatchDeleteOpen(false);
      table.resetRowSelection();
      await load();
    } finally {
      setBatchDeleting(false);
    }
  }

  async function openRecords(site: ResourceSite) {
    setRecordsFor(site);
    setRecordsLoading(true);
    try {
      const res = await fetch(`/api/resource-sites/${site.id}/health-records`);
      const body = (await res.json().catch(() => ({}))) as { items?: HealthRecord[] };
      setRecords(body.items ?? []);
    } finally {
      setRecordsLoading(false);
    }
  }

  const healthFilterFn = (row: { getValue: (id: string) => unknown }, id: string, value: unknown) =>
    !Array.isArray(value) || value.length === 0 || value.includes(row.getValue(id));

  const columns: ColumnDef<ResourceSite>[] = [
    {
      id: "select",
      header: ({ table }) => (
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && "indeterminate")
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="全选本页"
          className="translate-y-0.5"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label={`选择 ${row.original.name}`}
          className="translate-y-0.5"
        />
      ),
      enableSorting: false,
      enableHiding: false,
      meta: { className: columnWidth.select },
    },
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="名称" />,
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <SiteIcon url={row.original.iconUrl} name={row.original.name} host={row.original.host} />
          {row.original.name}
        </div>
      ),
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate font-medium" },
    },
    {
      accessorKey: "host",
      header: ({ column }) => <DataTableColumnHeader column={column} title="网址" />,
      cell: ({ row }) => (
        <ExternalLink href={`https://${row.original.host}`} className="text-muted-foreground">
          {`https://${row.original.host}`}
        </ExternalLink>
      ),
      meta: {
        label: "网址",
        className: columnWidth.address,
        tdClassName: "truncate font-mono text-xs text-muted-foreground",
      },
    },
    {
      id: "interfaces",
      accessorFn: (site) => site.interfaceCount,
      header: ({ column }) => <DataTableColumnHeader column={column} title="接口" />,
      cell: ({ row }) => (
        <Button
          variant="ghost"
          className="h-auto p-0 tabular-nums underline-offset-4 hover:underline"
          onClick={() => setDetailSiteId(row.original.id)}
          title="查看接口详情"
        >
          {row.original.interfaceCount}
        </Button>
      ),
      meta: { label: "接口", className: columnWidth.count },
    },
    {
      id: "health",
      accessorFn: (site) => site.healthStatus,
      header: ({ column }) => <DataTableColumnHeader column={column} title="状态（延迟）" />,
      cell: ({ row }) => {
        const site = row.original;
        const health = HEALTH_LABELS[site.healthStatus] ?? HEALTH_LABELS.unknown!;
        return (
          <Button
            variant="ghost"
            className="h-auto gap-1.5 p-0"
            aria-label="查看检测记录"
            onClick={() => void openRecords(site)}
            title="查看检测记录"
          >
            <Badge variant={health.variant}>{health.label}</Badge>
            {site.lastCheck?.latencyMs != null && (
              <span className="tabular-nums text-xs text-muted-foreground">
                {site.lastCheck.latencyMs}ms
              </span>
            )}
          </Button>
        );
      },
      filterFn: healthFilterFn,
      meta: { label: "状态（延迟）", className: columnWidth.compact },
    },
    {
      accessorKey: "remark",
      header: ({ column }) => <DataTableColumnHeader column={column} title="备注" />,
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
        const site = row.original;
        return (
          <DataTableRowActions
            label={`操作 ${site.name}`}
            actions={[
              {
                label: "检测",
                icon: Activity,
                disabled: checkingId === site.id,
                onSelect: () => void handleCheck(site),
              },
              { label: "查看", icon: Eye, onSelect: () => setDetailSiteId(site.id) },
              { label: "编辑", icon: Pencil, onSelect: () => void openEdit(site) },
              {
                label: "删除",
                icon: Trash2,
                destructive: true,
                onSelect: () => setDeleteTarget(site),
              },
            ]}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const recordColumns: ColumnDef<HealthRecord>[] = [
    {
      accessorKey: "checkedAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title="时间" />,
      cell: ({ row }) => new Date(row.original.checkedAt).toLocaleString("zh-CN"),
      meta: {
        label: "时间",
        className: columnWidth.name,
        tdClassName: "text-xs text-muted-foreground",
      },
    },
    {
      id: "result",
      accessorFn: (r) => (r.ok ? "ok" : "failed"),
      header: "结果",
      cell: ({ row }) => (
        <Badge variant={row.original.ok ? "ok" : "danger"}>
          {row.original.ok ? "可用" : "失效"}
        </Badge>
      ),
      meta: { label: "结果", className: columnWidth.short },
    },
    {
      id: "latency",
      accessorFn: (r) => r.latencyMs ?? -1,
      header: ({ column }) => <DataTableColumnHeader column={column} title="延迟" />,
      cell: ({ row }) => (row.original.latencyMs === null ? "-" : `${row.original.latencyMs}ms`),
      meta: { label: "延迟", className: columnWidth.count, tdClassName: "tabular-nums" },
    },
    {
      accessorKey: "reason",
      header: "原因",
      cell: ({ row }) => row.original.reason ?? "-",
      meta: {
        label: "原因",
        className: columnWidth.address,
        tdClassName: "truncate text-muted-foreground",
      },
    },
  ];

  const { table } = useDataTable({ data: items, columns, getRowId: (site) => String(site.id) });
  const { table: recordTable } = useDataTable({
    data: records,
    columns: recordColumns,
    getRowId: (r) => String(r.id),
  });

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="影视站点"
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
        toolbar={
          <DataTableToolbar
            table={table}
            searchPlaceholder="按站点名称搜索"
            searchValue={search}
            onSearchChange={setSearch}
            filters={[
              {
                columnId: "health",
                title: "状态",
                options: Object.entries(HEALTH_LABELS).map(([key, value]) => ({
                  label: value.label,
                  value: key,
                })),
                value: healthFilter === "all" ? [] : [healthFilter],
                onValueChange: (values) => setHealthFilter(values[0] ?? "all"),
              },
            ]}
          />
        }
        empty={<StateEmpty description="还没有站点——点右上角「添加」添加一个互联网影视资源站" />}
      >
        <DataTableBulkActions table={table} entityName="站点">
          <Button
            variant="secondary"
            size="sm"
            disabled={batchChecking}
            onClick={() => void handleBatchCheck()}
          >
            <Zap className="size-4" />
            批量检测
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={batchDeleting}
            onClick={() => setBatchDeleteOpen(true)}
          >
            <Trash2 className="size-4" />
            批量删除
          </Button>
        </DataTableBulkActions>
      </DataTableView>

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑站点" : "新建站点"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="resource-site-host">Host</Label>
              <Input
                id="resource-site-host"
                placeholder="如：example.com 或 example.com:8080"
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
              />
              {formErrors.host && <p className="text-xs text-danger">{formErrors.host}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="resource-site-name">站点名称</Label>
              <Input
                id="resource-site-name"
                placeholder="显示在 TVBox 站点列表中"
                maxLength={100}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
              {formErrors.name && <p className="text-xs text-danger">{formErrors.name}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="resource-site-remark">备注</Label>
              <Textarea
                id="resource-site-remark"
                rows={2}
                maxLength={500}
                value={form.remark}
                onChange={(e) => setForm({ ...form, remark: e.target.value })}
              />
            </div>
            {editing && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="resource-site-default">默认接口</Label>
                <Select
                  value={form.defaultInterfaceId || "__none__"}
                  onValueChange={(value) =>
                    setForm({ ...form, defaultInterfaceId: value === "__none__" ? "" : value })
                  }
                >
                  <SelectTrigger id="resource-site-default" className="w-full">
                    <SelectValue
                      placeholder={editInterfacesLoading ? "加载接口…" : "选择默认接口"}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">不设置（取创建最早的接口）</SelectItem>
                    {editInterfaces.map((entry) => (
                      <SelectItem key={entry.id} value={String(entry.id)}>
                        {entry.name} · #{entry.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-subtle">仅可选择该站点下已关联的接口。</p>
              </div>
            )}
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

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除该站点？"
        description={
          <>
            删除后「{deleteTarget?.name ?? ""}」下的接口只解除关联，不会被删除；检测记录随站点清除。
          </>
        }
        onConfirm={() => void handleDelete()}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title="确认批量删除？"
        description={
          <>
            将删除已选的 {table.getFilteredSelectedRowModel().rows.length}{" "}
            个站点，其下接口只解除关联、不会被删除。
          </>
        }
        busy={batchDeleting}
        onConfirm={() => void handleBatchDelete()}
      />

      <Dialog open={recordsFor !== null} onOpenChange={(open) => !open && setRecordsFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{recordsFor ? `检测记录：${recordsFor.name}` : "检测记录"}</DialogTitle>
          </DialogHeader>
          <div className="max-h-96 overflow-y-auto">
            <DataTableView
              table={recordTable}
              loading={recordsLoading}
              empty={<StateEmpty description="还没有检测记录" />}
            />
          </div>
        </DialogContent>
      </Dialog>

      <ResourceSiteDetailDialog siteId={detailSiteId} onClose={() => setDetailSiteId(null)} />
    </div>
  );
}

export default function ResourceSites() {
  return (
    <PageShell>
      <ResourceSitesPage />
    </PageShell>
  );
}
