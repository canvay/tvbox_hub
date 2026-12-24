import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState } from "react";
import {
  ConfirmDialog,
  EXTERNAL_CHECK_STATUS_META,
  ExternalCheckBadge,
  NameCell,
  latencyColumn,
  notify,
  PageHeader,
  StateEmpty,
  timestampsColumn,
} from "@/components/common";
import {
  DataTableBulkActions,
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
  arrayFilterFn,
  columnWidth,
  defaultColumnVisibility,
  searchFieldsFilterFn,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Activity, Eye, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import type { ExternalConfig } from "@tvbox-hub/shared";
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
import { Spinner } from "@/components/ui/spinner";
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
  const [formErrors, setFormErrors] = useState<{ name?: string; url?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExternalConfig | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState<"check" | "delete" | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  const columns: ColumnDef<ExternalConfig>[] = [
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
      cell: ({ row }) => <NameCell name={row.original.name} className="font-medium" />,
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate font-medium" },
    },
    {
      accessorKey: "url",
      header: "地址",
      cell: ({ row }) => <ExternalLink href={row.original.url} className="text-muted-foreground" />,
      meta: {
        label: "地址",
        className: columnWidth.address,
        tdClassName: "truncate font-mono text-xs text-muted-foreground",
      },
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
    timestampsColumn<ExternalConfig>(),
    {
      id: "health",
      accessorFn: (rec) => rec.lastCheckStatus,
      header: ({ column }) => <DataTableColumnHeader column={column} title="健康状态" />,
      cell: ({ row }) => <ExternalCheckBadge status={row.original.lastCheckStatus} />,
      filterFn: arrayFilterFn,
      enableSorting: false,
      meta: { label: "健康状态", className: columnWidth.compact },
    },
    latencyColumn<ExternalConfig>((rec) => rec.lastCheckLatencyMs),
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
                label: "查看",
                icon: Eye,
                onSelect: () => {
                  window.location.hash = `#/external/${rec.id}`;
                },
              },
              { label: "编辑", icon: Pencil, onSelect: () => openEdit(rec) },
              {
                label: "检测",
                icon: Activity,
                disabled: checkingId === rec.id,
                onSelect: () => void handleCheck(rec),
              },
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

  const { table } = useDataTable({
    data: items,
    columns,
    getRowId: (rec) => String(rec.id),
    initialColumnVisibility: defaultColumnVisibility,
    globalFilterFn: searchFieldsFilterFn<ExternalConfig>(["name", "url"]),
  });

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
    setFormErrors({});
    setFormOpen(true);
  }

  function openEdit(rec: ExternalConfig) {
    setEditing(rec);
    setForm({ name: rec.name, url: rec.url, remark: rec.remark ?? "" });
    setFormErrors({});
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const nextErrors: { name?: string; url?: string } = {};
    if (!form.name.trim()) nextErrors.name = "名称不能为空";
    if (!URL_PATTERN.test(form.url.trim())) {
      nextErrors.url = "地址必须是 http(s):// 开头的 URL";
    }
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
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
        setFormErrors({ form: body.error ?? "保存失败" });
        return;
      }
      notify.success(editing ? "外部配置源已更新" : "外部配置源已添加");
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
    notify.success("外部配置源已删除");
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

  async function handleBatchCheck() {
    const ids = table.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
    if (!ids.length) return;
    setBatchBusy("check");
    try {
      const res = await fetch("/api/external-configs/batch/check", {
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
        notify.error(body.error ?? "批量检测失败");
        return;
      }
      const failed = body.results?.filter((r) => !r.ok).length ?? 0;
      notify.success(
        `已检测 ${body.checked ?? 0} 个，其中 ${failed} 个不通` +
          (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      table.resetRowSelection();
      await load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "批量检测失败");
    } finally {
      setBatchBusy(null);
    }
  }

  async function handleBatchDelete() {
    const ids = table.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
    if (!ids.length) return;
    setBatchBusy("delete");
    try {
      const res = await fetch("/api/external-configs/batch/delete", {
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
        `已删除 ${body.deleted ?? 0} 个` + (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      setBatchDeleteOpen(false);
      table.resetRowSelection();
      await load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "批量删除失败");
    } finally {
      setBatchBusy(null);
    }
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
        title="外部配置源"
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
        toolbar={
          <DataTableToolbar
            table={table}
            searchFields={["name", "url"]}
            filters={[
              {
                columnId: "health",
                title: "健康状态",
                options: Object.entries(EXTERNAL_CHECK_STATUS_META).map(([key, meta]) => ({
                  label: meta.label,
                  value: key,
                })),
                counts: table.getColumn("health")?.getFacetedUniqueValues() as
                  Map<string, number> | undefined,
              },
            ]}
          />
        }
        empty={<StateEmpty description="还没有外部配置源——点右上角「添加」" />}
      >
        <DataTableBulkActions table={table} entityName="外部配置源">
          <Button
            variant="secondary"
            size="sm"
            disabled={batchBusy !== null}
            onClick={() => void handleBatchCheck()}
          >
            {batchBusy === "check" ? <Loader2 className="animate-spin" /> : <Activity />}
            批量检测
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={batchBusy !== null}
            onClick={() => setBatchDeleteOpen(true)}
          >
            {batchBusy === "delete" ? <Loader2 className="animate-spin" /> : <Trash2 />}
            批量删除
          </Button>
        </DataTableBulkActions>
      </DataTableView>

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
            <DialogTitle>{editing ? "编辑外部配置源" : "新增外部配置源"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave}>
            <FieldGroup>
              <Field data-invalid={!!formErrors.name}>
                <FieldLabel htmlFor="ext-name">名称</FieldLabel>
                <Input
                  id="ext-name"
                  placeholder="如：儿童模式源"
                  maxLength={50}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  aria-invalid={!!formErrors.name}
                  aria-describedby={formErrors.name ? "ext-name-error" : undefined}
                />
                {formErrors.name && <FieldError id="ext-name-error">{formErrors.name}</FieldError>}
              </Field>
              <Field data-invalid={!!formErrors.url}>
                <FieldLabel htmlFor="ext-url">配置地址</FieldLabel>
                <Input
                  id="ext-url"
                  placeholder="https://example.com/config.json"
                  value={form.url}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  aria-invalid={!!formErrors.url}
                  aria-describedby={formErrors.url ? "ext-url-error" : undefined}
                />
                {formErrors.url && <FieldError id="ext-url-error">{formErrors.url}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="ext-remark">备注</FieldLabel>
                <Input
                  id="ext-remark"
                  placeholder="选填"
                  maxLength={200}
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

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除该外部配置源？"
        description={<>删除后「{deleteTarget?.name}」不再出现在列表中；已导入的站点不受影响。</>}
        onConfirm={() => void handleDelete(deleteTarget!)}
      />

      {/* 批量删除确认 */}
      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title="批量删除已勾选的外部配置源？"
        description={
          <>
            将删除已勾选的 {table.getFilteredSelectedRowModel().rows.length}{" "}
            个外部配置源；已导入的站点不受影响。
          </>
        }
        confirmLabel="确定删除"
        busy={batchBusy !== null}
        onConfirm={() => void handleBatchDelete()}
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
