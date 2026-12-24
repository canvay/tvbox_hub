import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ConfirmDialog,
  HEALTH_STATUS_META,
  HealthBadge,
  LISTING_STATUS_FILTER_OPTIONS,
  NameCell,
  applyListingStatus,
  listingStatusColumn,
  latencyColumn,
  listingStatusQuery,
  nextListingStatusFilter,
  listingStatusRowAction,
  notify,
  PageHeader,
  sourceColumn,
  SourceField,
  sourcePatch,
  sourceToFormValue,
  StateEmpty,
  timestampsColumn,
  type ListingStatusFilter,
} from "@/components/common";
import { useLatestCallback } from "@/components/common/listing-status";
import {
  DataTableBulkActions,
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
  columnWidth,
  arrayFilterFn,
  defaultColumnVisibility,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Activity, CircleCheck, CircleMinus, Eye, Pencil, Plus, Trash2, Zap } from "lucide-react";
import type { ListingStatus, ResourceSite } from "@tvbox-hub/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import { ResourceSiteDetailDialog } from "@/components/resource-site-detail-dialog";
import { ResourceSiteDrawer, type ResourceSiteDrawerMode } from "@/components/resource-site-drawer";
import { SiteIcon } from "@/components/site-icon";

interface HealthRecord {
  id: number;
  ok: boolean;
  latencyMs: number | null;
  reason: string | null;
  checkedAt: string;
}

interface FormState {
  host: string;
  name: string;
  remark: string;
  /** 来源：见 SourceField 的取值约定 */
  source: string;
}

const EMPTY_FORM: FormState = {
  host: "",
  name: "",
  remark: "",
  source: sourceToFormValue({ kind: "manual", ref: null, name: null }),
};
const HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;

function ResourceSitesPage() {
  const [items, setItems] = useState<ResourceSite[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [healthFilter, setHealthFilter] = useState("all");
  const [listingFilter, setListingFilter] = useState<ListingStatusFilter>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof FormState | "form", string>>>(
    {},
  );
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
  const [drawer, setDrawer] = useState<{ siteId: number; mode: ResourceSiteDrawerMode } | null>(
    null,
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (healthFilter !== "all") params.set("health", healthFilter);
      const listingStatus = listingStatusQuery(listingFilter);
      if (listingStatus) params.set("listingStatus", listingStatus);
      const res = await fetch(`/api/resource-sites?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: ResourceSite[] };
      setItems(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载站点列表失败");
    } finally {
      setLoading(false);
    }
  }, [search, healthFilter, listingFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormOpen(true);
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
    if (saving || !validateForm()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/resource-sites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: form.host.trim(),
          name: form.name.trim(),
          remark: form.remark.trim() || undefined,
          ...sourcePatch(null, form.source),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFormErrors({ form: body.error ?? "保存失败" });
        return;
      }
      notify.success("站点已添加");
      setFormOpen(false);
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

  const refreshAfterListingStatus = useLatestCallback(async () => {
    table.resetRowSelection();
    await load();
  });

  async function handleListingStatus(ids: number[], status: ListingStatus) {
    const endpoint = "/api/resource-sites/batch/listing-status";
    await applyListingStatus({
      endpoint,
      ids,
      status,
      entityName: "站点",
      onDone: refreshAfterListingStatus,
      onUndo: async () => {
        await applyListingStatus({
          endpoint,
          ids,
          status: status === "listed" ? "unlisted" : "listed",
          entityName: "站点",
          onDone: refreshAfterListingStatus,
        });
      },
    });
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

  const source = sourceColumn<ResourceSite>();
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
        <NameCell
          name={row.original.name}
          href={`https://${row.original.host}`}
          icon={
            <SiteIcon
              url={row.original.iconUrl}
              name={row.original.name}
              host={row.original.host}
            />
          }
          className="font-medium"
        />
      ),
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate font-medium" },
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
    listingStatusColumn<ResourceSite>(),
    // 网址列移除后由「来源」列吸收剩余宽度，保证名称列维持 columnWidth.name（180px）限长
    {
      ...source,
      meta: { ...source.meta, className: columnWidth.address },
    },
    timestampsColumn<ResourceSite>(),
    {
      id: "health",
      accessorFn: (site) => site.healthStatus,
      header: ({ column }) => <DataTableColumnHeader column={column} title="健康状态" />,
      cell: ({ row }) => {
        const site = row.original;
        return (
          <Button
            variant="ghost"
            className="h-auto gap-1.5 p-0"
            aria-label="查看检测记录"
            onClick={() => void openRecords(site)}
            title="查看检测记录"
          >
            <HealthBadge status={site.healthStatus} />
          </Button>
        );
      },
      filterFn: arrayFilterFn,
      enableSorting: false,
      meta: { label: "健康状态", className: columnWidth.compact },
    },
    latencyColumn<ResourceSite>((site) => site.lastCheck?.latencyMs),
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
                label: "查看",
                icon: Eye,
                onSelect: () => setDrawer({ siteId: site.id, mode: "view" }),
              },
              {
                label: "编辑",
                icon: Pencil,
                onSelect: () => setDrawer({ siteId: site.id, mode: "edit" }),
              },
              {
                label: "检测",
                icon: Activity,
                disabled: checkingId === site.id,
                onSelect: () => void handleCheck(site),
              },
              listingStatusRowAction(
                site.listingStatus,
                (status) => void handleListingStatus([site.id], status),
              ),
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

  // 检测记录表沿用 #212 统一口径：更新时间紧邻健康状态左侧、延迟独立默认隐藏、原因吸收剩余宽度
  const recordColumns: ColumnDef<HealthRecord>[] = [
    {
      accessorKey: "checkedAt",
      header: "更新时间",
      cell: ({ row }) => new Date(row.original.checkedAt).toLocaleString("zh-CN"),
      meta: {
        label: "更新时间",
        className: columnWidth.compact,
        tdClassName: "text-xs text-muted-foreground",
      },
    },
    {
      id: "health",
      accessorFn: (r) => (r.ok ? "ok" : "failed"),
      header: "健康状态",
      cell: ({ row }) => <HealthBadge status={row.original.ok ? "ok" : "failed"} />,
      filterFn: arrayFilterFn,
      enableSorting: false,
      meta: { label: "健康状态", className: columnWidth.short },
    },
    latencyColumn<HealthRecord>((r) => r.latencyMs),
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

  const { table } = useDataTable({
    data: items,
    columns,
    getRowId: (site) => String(site.id),
    initialColumnVisibility: defaultColumnVisibility,
  });
  const { table: recordTable } = useDataTable({
    data: records,
    columns: recordColumns,
    getRowId: (r) => String(r.id),
    initialColumnVisibility: defaultColumnVisibility,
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
                title: "健康状态",
                options: Object.entries(HEALTH_STATUS_META).map(([key, meta]) => ({
                  label: meta.label,
                  value: key,
                })),
                value: healthFilter === "all" ? [] : [healthFilter],
                onValueChange: (values) => {
                  setHealthFilter(values[0] ?? "all");
                  table.resetRowSelection();
                },
              },
              {
                columnId: "listingStatus",
                title: "上架状态",
                options: LISTING_STATUS_FILTER_OPTIONS,
                value: listingFilter === "all" ? [] : [listingFilter],
                onValueChange: (values) => {
                  setListingFilter(nextListingStatusFilter(listingFilter, values));
                  table.resetRowSelection();
                },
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
            onClick={() => void handleListingStatus(selectedIds(), "listed")}
          >
            <CircleCheck className="size-4" />
            批量上架
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleListingStatus(selectedIds(), "unlisted")}
          >
            <CircleMinus className="size-4" />
            批量下架
          </Button>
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
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建站点</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave}>
            <FieldGroup>
              <Field data-invalid={!!formErrors.host}>
                <FieldLabel htmlFor="resource-site-host">Host</FieldLabel>
                <Input
                  id="resource-site-host"
                  placeholder="如：example.com 或 example.com:8080"
                  value={form.host}
                  onChange={(e) => {
                    setForm({ ...form, host: e.target.value });
                    if (formErrors.host) {
                      setFormErrors((prev) => ({ ...prev, host: undefined }));
                    }
                  }}
                  aria-invalid={!!formErrors.host}
                  aria-describedby={formErrors.host ? "resource-site-host-error" : undefined}
                />
                {formErrors.host && (
                  <FieldError id="resource-site-host-error">{formErrors.host}</FieldError>
                )}
              </Field>
              <Field data-invalid={!!formErrors.name}>
                <FieldLabel htmlFor="resource-site-name">站点名称</FieldLabel>
                <Input
                  id="resource-site-name"
                  placeholder="显示在 TVBox 站点列表中"
                  maxLength={100}
                  value={form.name}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    if (formErrors.name) {
                      setFormErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                  aria-invalid={!!formErrors.name}
                  aria-describedby={formErrors.name ? "resource-site-name-error" : undefined}
                />
                {formErrors.name && (
                  <FieldError id="resource-site-name-error">{formErrors.name}</FieldError>
                )}
              </Field>
              <SourceField
                id="resource-site-source"
                value={form.source}
                onChange={(value) => setForm((prev) => ({ ...prev, source: value }))}
              />
              <Field>
                <FieldLabel htmlFor="resource-site-remark">备注</FieldLabel>
                <Textarea
                  id="resource-site-remark"
                  rows={2}
                  maxLength={500}
                  value={form.remark}
                  onChange={(e) => setForm({ ...form, remark: e.target.value })}
                />
              </Field>
              {formErrors.form && <FieldError>{formErrors.form}</FieldError>}
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                  取消
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving && <Spinner className="py-0" />}
                  确定
                </Button>
              </DialogFooter>
            </FieldGroup>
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
              toolbar={
                <DataTableToolbar
                  table={recordTable}
                  filters={[
                    {
                      columnId: "health",
                      title: "健康状态",
                      options: Object.entries(HEALTH_STATUS_META).map(([key, meta]) => ({
                        label: meta.label,
                        value: key,
                      })),
                    },
                  ]}
                />
              }
            />
          </div>
        </DialogContent>
      </Dialog>

      <ResourceSiteDetailDialog siteId={detailSiteId} onClose={() => setDetailSiteId(null)} />

      <ResourceSiteDrawer
        siteId={drawer?.siteId ?? null}
        mode={drawer?.mode ?? "view"}
        onClose={() => setDrawer(null)}
        onChanged={load}
      />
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
