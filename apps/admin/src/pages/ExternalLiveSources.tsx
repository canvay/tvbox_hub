import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  type ColumnDef,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  ConfirmDialog,
  HEALTH_STATUS_META,
  HealthBadge,
  NameCell,
  notify,
  PageHeader,
  sourceColumn,
  SourceField,
  sourcePatch,
  sourceToFormValue,
  StateEmpty,
  timestampsColumn,
} from "@/components/common";
import {
  DataTableBulkActions,
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  columnWidth,
} from "@/components/data-table";
import { Activity, Eye, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import {
  EXTERNAL_LIVE_CATEGORIES,
  EXTERNAL_LIVE_CATEGORY_LABELS,
  type ExternalLiveSource,
} from "@tvbox-hub/shared";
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
import { ExternalLink } from "@/components/external-link";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface FormState {
  name: string;
  url: string;
  epg: string;
  playerType: string;
  /** 来源：见 SourceField 的取值约定 */
  source: string;
}

const PLAYER_TYPE_NONE = "__none__";
const PLAYER_TYPE_OPTIONS = [
  { value: "-1", label: "跟随全局默认 (-1)" },
  { value: "0", label: "系统播放器 (0)" },
  { value: "1", label: "IJK (1)" },
  { value: "2", label: "Exo (2)" },
  { value: "10", label: "MXPlayer (10)" },
];

const EMPTY: FormState = {
  name: "",
  url: "",
  epg: "",
  playerType: PLAYER_TYPE_NONE,
  source: sourceToFormValue({ kind: "manual", ref: null, name: null }),
};

/** 从订阅地址提取文件名作为默认名称：去 query/hash 与尾部斜杠，保留扩展名并解码 */
function deriveNameFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    let decoded = pathname;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      // 非法百分号编码时保留原始路径
    }
    const segments = decoded.split("/").filter(Boolean);
    return segments[segments.length - 1] ?? "";
  } catch {
    return "";
  }
}

/** 外部直播源列表：外部订阅条目落成的一等实体，详情里显式抓取并解析导入 */
function ExternalLiveSourcesPage() {
  const [items, setItems] = useState<ExternalLiveSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExternalLiveSource | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [nameTouched, setNameTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExternalLiveSource | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 20,
  });
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState<"check" | "delete" | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/external-live-sources");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setItems(((await res.json()) as { items: ExternalLiveSource[] }).items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openForm(item: ExternalLiveSource | null) {
    setEditing(item);
    setForm({
      name: item?.name ?? "",
      url: item?.url ?? "",
      epg: item?.epg ?? "",
      playerType: item?.playerType != null ? String(item.playerType) : PLAYER_TYPE_NONE,
      source: sourceToFormValue(item?.source),
    });
    setNameTouched(false);
    setError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (savingForm) return;
    // 地址填完直接回车提交时 blur 可能尚未触发，这里兜底再取一次文件名
    const name = form.name.trim() || (!nameTouched ? deriveNameFromUrl(form.url) : "");
    setSavingForm(true);
    try {
      const res = await fetch(
        editing ? `/api/external-live-sources/${editing.id}` : "/api/external-live-sources",
        {
          method: editing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            ...(!editing ? { url: form.url.trim() } : {}),
            epg: form.epg.trim(),
            playerType: form.playerType === PLAYER_TYPE_NONE ? null : Number(form.playerType),
            ...sourcePatch(editing?.source, form.source),
          }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        hasSnapshot?: boolean;
      };
      if (!res.ok) {
        setError(body.error ?? "保存失败");
        return;
      }
      setFormOpen(false);
      if (!editing && body.hasSnapshot === false) {
        notify.warning("已添加，但首次拉取失败，可稍后点「重新拉取」补抓");
      } else {
        notify.success(editing ? "已更新" : "已添加并抓取");
      }
      await load();
    } finally {
      setSavingForm(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/external-live-sources/${deleteTarget.id}`, { method: "DELETE" });
    if (!res.ok) return notify.error("删除失败");
    notify.success("已删除");
    setDeleteTarget(null);
    await load();
  }

  async function handleCheck(item: ExternalLiveSource) {
    setCheckingId(item.id);
    try {
      const res = await fetch(`/api/external-live-sources/${item.id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return notify.error(body.error ?? "检测失败");
      // 检测已落库健康状态，刷新列表使健康列同步
      await load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "检测失败");
    } finally {
      setCheckingId(null);
    }
  }

  async function handleBatchCheck() {
    const ids = table.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
    if (!ids.length) return;
    setBatchBusy("check");
    try {
      const res = await fetch("/api/external-live-sources/batch/check", {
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
      if (!res.ok) return notify.error(body.error ?? "批量检测失败");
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
      const res = await fetch("/api/external-live-sources/batch/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        deleted?: number;
        missing?: number;
        error?: string;
      };
      if (!res.ok) return notify.error(body.error ?? "批量删除失败");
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

  function renderHealth(item: ExternalLiveSource) {
    return (
      <div className="flex items-center gap-1.5" title={item.lastCheck?.reason ?? undefined}>
        <HealthBadge status={item.healthStatus} />
        {item.lastCheck?.latencyMs != null && (
          <span className="tabular-nums text-xs text-muted-foreground">
            {item.lastCheck.latencyMs}ms
          </span>
        )}
      </div>
    );
  }

  const arrayFilter = (row: { getValue: (id: string) => unknown }, id: string, value: unknown) =>
    !Array.isArray(value) || value.length === 0 || value.includes(row.getValue(id));

  const columns: ColumnDef<ExternalLiveSource>[] = [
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
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate" },
    },
    {
      accessorKey: "category",
      header: ({ column }) => <DataTableColumnHeader column={column} title="格式" />,
      cell: ({ row }) =>
        row.original.category ? (
          <Badge variant="outline">{EXTERNAL_LIVE_CATEGORY_LABELS[row.original.category]}</Badge>
        ) : (
          <span className="text-xs text-subtle">未识别</span>
        ),
      filterFn: arrayFilter,
      enableSorting: false,
      meta: { label: "格式", className: columnWidth.short },
    },
    sourceColumn<ExternalLiveSource>(),
    timestampsColumn<ExternalLiveSource>(),
    {
      accessorKey: "url",
      header: "订阅地址",
      cell: ({ row }) => <ExternalLink href={row.original.url} className="text-muted-foreground" />,
      meta: {
        label: "订阅地址",
        className: columnWidth.address,
        tdClassName: "truncate font-mono text-xs text-muted-foreground",
      },
    },
    {
      id: "health",
      accessorFn: (item) => item.healthStatus,
      header: ({ column }) => <DataTableColumnHeader column={column} title="状态" />,
      cell: ({ row }) => renderHealth(row.original),
      filterFn: arrayFilter,
      enableSorting: false,
      meta: { label: "状态", className: columnWidth.compact },
    },
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => {
        const item = row.original;
        return (
          <DataTableRowActions
            label={`操作 ${item.name}`}
            actions={[
              {
                label: "查看详情",
                icon: Eye,
                onSelect: () => {
                  window.location.hash = `#/external-live/${item.id}`;
                },
              },
              {
                label: "检测",
                icon: Activity,
                disabled: checkingId === item.id,
                onSelect: () => void handleCheck(item),
              },
              { label: "编辑", icon: Pencil, onSelect: () => openForm(item) },
              {
                label: "删除",
                icon: Trash2,
                destructive: true,
                onSelect: () => setDeleteTarget(item),
              },
            ]}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const table = useReactTable({
    data: items,
    columns,
    state: { sorting, columnVisibility, rowSelection, pagination },
    getRowId: (row) => String(row.id),
    enableRowSelection: true,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  });

  const pageCount = table.getPageCount();

  useEffect(() => {
    if (pageCount > 0 && pagination.pageIndex >= pageCount) {
      table.setPageIndex(pageCount - 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, pagination.pageIndex]);

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="外部直播源"
        description="保存订阅地址，添加时自动抓取识别；查看只读最近快照，可重新拉取、勾选导入频道。"
        actions={
          <Button onClick={() => openForm(null)}>
            <Plus />
            添加
          </Button>
        }
      />
      <DataTableView
        table={table}
        loading={loading}
        empty={
          items.length === 0 ? (
            <StateEmpty description="还没有外部直播源" />
          ) : (
            <StateEmpty description="当前筛选下没有外部直播源" />
          )
        }
        toolbar={
          <DataTableToolbar
            table={table}
            searchPlaceholder="按名称搜索"
            searchKey="name"
            filters={[
              {
                columnId: "category",
                title: "格式",
                options: EXTERNAL_LIVE_CATEGORIES.map((cat) => ({
                  label: EXTERNAL_LIVE_CATEGORY_LABELS[cat],
                  value: cat,
                })),
                counts: table.getColumn("category")?.getFacetedUniqueValues() as
                  Map<string, number> | undefined,
              },
              {
                columnId: "health",
                title: "状态",
                options: Object.entries(HEALTH_STATUS_META).map(([key, meta]) => ({
                  label: meta.label,
                  value: key,
                })),
                counts: table.getColumn("health")?.getFacetedUniqueValues() as
                  Map<string, number> | undefined,
              },
            ]}
          />
        }
      >
        <DataTableBulkActions table={table} entityName="直播源">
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

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑外部直播源" : "添加外部直播源"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="els-url">订阅地址</FieldLabel>
                <Input
                  id="els-url"
                  value={form.url}
                  disabled={!!editing}
                  placeholder="https://example.com/live.txt"
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  onBlur={() => {
                    if (nameTouched) return;
                    const derived = deriveNameFromUrl(form.url);
                    if (derived) setForm((prev) => ({ ...prev, name: derived }));
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="els-name">名称</FieldLabel>
                <Input
                  id="els-name"
                  value={form.name}
                  onChange={(e) => {
                    setNameTouched(true);
                    setForm({ ...form, name: e.target.value });
                  }}
                />
              </Field>
              <SourceField
                id="els-source"
                value={form.source}
                onChange={(value) => setForm({ ...form, source: value })}
                allowUnset={editing !== null}
                exclude={editing ? { type: "external-live-source", id: editing.id } : undefined}
              />
              <Field>
                <FieldLabel htmlFor="els-epg">epg</FieldLabel>
                <Input
                  id="els-epg"
                  value={form.epg}
                  onChange={(e) => setForm({ ...form, epg: e.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="els-player">播放类型</FieldLabel>
                <Select
                  value={form.playerType}
                  onValueChange={(value) => setForm({ ...form, playerType: value })}
                >
                  <SelectTrigger id="els-player" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PLAYER_TYPE_NONE}>不设置</SelectItem>
                    {PLAYER_TYPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {error && <FieldError>{error}</FieldError>}
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                  取消
                </Button>
                <Button type="submit" disabled={savingForm}>
                  {savingForm && <Spinner className="py-0" />}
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
        title="删除该外部直播源？"
        description="快照与解析结果一并删除，已导入的频道不受影响。"
        confirmLabel="确定删除"
        onConfirm={() => void handleDelete()}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title="批量删除已勾选的外部直播源？"
        description={
          <>
            将删除已勾选的 {table.getFilteredSelectedRowModel().rows.length}{" "}
            个外部直播源；快照与解析结果一并删除，已导入的频道不受影响。
          </>
        }
        confirmLabel="确定删除"
        busy={batchBusy !== null}
        onConfirm={() => void handleBatchDelete()}
      />
    </div>
  );
}

export default function ExternalLiveSources() {
  return (
    <PageShell>
      <ExternalLiveSourcesPage />
    </PageShell>
  );
}
