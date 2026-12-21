import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ConfirmDialog,
  HEALTH_STATUS_META,
  HealthBadge,
  notify,
  PageHeader,
  StateEmpty,
} from "@/components/common";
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
import { Activity, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import type {
  JarBoundInterface,
  PoolReference,
  SettingsPoolsResponse,
  SpiderJarPoolItem,
  WallpaperPoolItem,
} from "@tvbox-hub/shared";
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
import { WallpaperTile } from "@/components/wallpaper-tile";
import { WallpaperPreviewDialog } from "@/components/wallpaper-preview-dialog";

/** 池类型：决定 API 路径与条目形态（原 flags 池已并入「视频解析」页） */
export type PoolKind = "wallpapers" | "spider-jars";

type PoolItem = WallpaperPoolItem | SpiderJarPoolItem;

/** PoolKind → 服务端响应字段名（spider jar 的 URL 段与字段名不同） */
const RESPONSE_KEY: Record<PoolKind, "wallpapers" | "spiderJars"> = {
  wallpapers: "wallpapers",
  "spider-jars": "spiderJars",
};

/** 每池的展示配置：标题、说明、表单与确认文案 */
const POOL_META: Record<
  PoolKind,
  {
    title: string;
    description: string;
    path: string;
    kindLabel: string;
    nameLabel: string;
    urlLabel: string;
    emptyHint: string;
    deleteHint: string;
  }
> = {
  wallpapers: {
    title: "壁纸",
    description: "每个方案最多选一张；删除被引用的壁纸会让方案回退为不设置。",
    path: "wallpapers",
    kindLabel: "壁纸",
    nameLabel: "壁纸名称",
    urlLabel: "壁纸地址",
    emptyHint: "还没有壁纸",
    deleteHint: "删除后，引用它的方案壁纸将回退为「不设置」。",
  },
  "spider-jars": {
    title: "爬虫包",
    description: "每个方案最多选一个；地址可带 md5 后缀约定，可检测地址是否可请求到资源。",
    path: "spider-jars",
    kindLabel: "爬虫包",
    nameLabel: "爬虫包名称",
    urlLabel: "爬虫包地址",
    emptyHint: "还没有爬虫包",
    deleteHint: "删除后，引用它的方案爬虫包配置将回退为空。",
  },
};

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const healthFilterFn = (row: { getValue: (id: string) => unknown }, id: string, value: unknown) =>
  !Array.isArray(value) || value.length === 0 || value.includes(row.getValue(id));

/** Jar 包表格列：标题 / 地址 / md5 / 接口（可点击查看列表）/ 状态 / 操作 */
function makeJarColumns({
  onViewInterfaces,
  onCheck,
  checkingId,
  onEdit,
  onDelete,
}: {
  onViewInterfaces: (item: SpiderJarPoolItem) => void;
  onCheck: (item: SpiderJarPoolItem) => void;
  checkingId: number | null;
  onEdit: (item: SpiderJarPoolItem) => void;
  onDelete: (item: SpiderJarPoolItem) => void;
}): ColumnDef<SpiderJarPoolItem>[] {
  return [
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
      header: ({ column }) => <DataTableColumnHeader column={column} title="标题" />,
      cell: ({ row }) => row.original.name,
      meta: { label: "标题", className: columnWidth.name, tdClassName: "truncate font-medium" },
    },
    {
      accessorKey: "url",
      header: "地址",
      cell: ({ row }) => <ExternalLink href={row.original.url} />,
      meta: {
        label: "地址",
        className: columnWidth.address,
        tdClassName: "truncate font-mono text-xs text-muted-foreground",
      },
    },
    {
      accessorKey: "md5",
      header: ({ column }) => <DataTableColumnHeader column={column} title="md5" />,
      cell: ({ row }) => row.original.md5 || "—",
      meta: {
        label: "md5",
        className: columnWidth.wide,
        tdClassName: "truncate font-mono text-xs",
      },
    },
    {
      id: "interfaces",
      accessorFn: (item) => item.interfaceCount,
      header: ({ column }) => <DataTableColumnHeader column={column} title="接口" />,
      cell: ({ row }) => (
        <Button
          variant="ghost"
          className="h-auto p-0 underline-offset-4 hover:underline"
          aria-label={`查看 ${row.original.name} 包含的接口`}
          title="查看包含的接口"
          onClick={() => onViewInterfaces(row.original)}
        >
          {row.original.interfaceCount}
        </Button>
      ),
      meta: { label: "接口", className: columnWidth.count, tdClassName: "tabular-nums" },
    },
    {
      id: "health",
      accessorFn: (item) => item.healthStatus,
      header: ({ column }) => <DataTableColumnHeader column={column} title="状态" />,
      cell: ({ row }) => {
        const item = row.original;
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
      },
      filterFn: healthFilterFn,
      enableSorting: false,
      meta: { label: "状态", className: columnWidth.compact },
    },
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => (
        <DataTableRowActions
          label={`操作爬虫包 ${row.original.name}`}
          actions={[
            {
              label: "检测",
              icon: Activity,
              disabled: checkingId === row.original.id,
              onSelect: () => onCheck(row.original),
            },
            { label: "编辑", icon: Pencil, onSelect: () => onEdit(row.original) },
            {
              label: "删除",
              icon: Trash2,
              destructive: true,
              onSelect: () => onDelete(row.original),
            },
          ]}
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];
}

/** 新增 / 编辑弹窗状态：null 为关闭；两态共用同一组表单字段，编辑态额外带条目 id */
type FormFields = { name: string; url: string; md5: string };
type FormState = FormFields & ({ mode: "add" } | { mode: "edit"; id: number });

const EMPTY_FIELDS: FormFields = { name: "", url: "", md5: "" };

interface DeleteTarget {
  id: number;
  label: string;
  profiles: PoolReference[];
}

/**
 * 设置项池独立页（票 24）：按 kind 渲染单一池的维护界面。
 * 原「配置设置」一页三池，后拆三页共用本组件；flags 池已并入「视频解析」页。
 */
function PoolPagePage({ kind }: { kind: PoolKind }) {
  const meta = POOL_META[kind];
  const [items, setItems] = useState<PoolItem[]>([]);
  const [loading, setLoading] = useState(true);

  /* 新增 / 编辑弹窗、删除确认 */
  const [form, setForm] = useState<FormState | null>(null);
  const [formErrors, setFormErrors] = useState<{ name?: string; url?: string; form?: string }>({});
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchChecking, setBatchChecking] = useState(false);
  /* 壁纸大图预览 */
  const [previewing, setPreviewing] = useState<WallpaperPoolItem | null>(null);
  /* 查看 Jar 包包含的接口：弹窗目标包 + 接口列表 */
  const [viewingJar, setViewingJar] = useState<{ id: number; name: string } | null>(null);
  const [jarInterfaces, setJarInterfaces] = useState<JarBoundInterface[]>([]);
  const [viewingLoading, setViewingLoading] = useState(false);

  async function openInterfaces(jar: SpiderJarPoolItem) {
    setViewingJar({ id: jar.id, name: jar.name });
    setJarInterfaces([]);
    setViewingLoading(true);
    try {
      const res = await fetch(`/api/settings-pools/spider-jars/${jar.id}/interfaces`);
      if (res.ok) {
        const body = (await res.json()) as { items: JarBoundInterface[] };
        setJarInterfaces(body.items);
      } else {
        notify.error("加载包内接口失败");
      }
    } finally {
      setViewingLoading(false);
    }
  }

  const load = useCallback(async () => {
    const res = await fetch("/api/settings-pools");
    if (res.ok) {
      const body = (await res.json()) as SettingsPoolsResponse;
      setItems(body[RESPONSE_KEY[kind]]);
    }
  }, [kind]);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      await load();
      setLoading(false);
    })();
  }, [load]);

  function openForm(next: FormState | null) {
    setFormErrors({});
    setForm(next);
  }

  async function handleError(res: Response, fallback: string) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    notify.error(body.error ?? fallback);
  }

  /** 弹窗提交：编辑态 PUT 到条目地址，新增态 POST 到池地址 */
  async function submitForm(e: FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    const name = form.name.trim();
    const url = form.url.trim();
    const nextErrors: { name?: string; url?: string } = {};
    if (!name) nextErrors.name = `${meta.kindLabel}名称不能为空`;
    const isEdit = form.mode === "edit";
    /* 壁纸编辑态地址锁定不可改，仅新增时校验地址 */
    if (!(kind === "wallpapers" && isEdit)) {
      if (!url) nextErrors.url = `${meta.kindLabel}地址不能为空`;
      else if (!isHttpUrl(url)) {
        nextErrors.url = `${meta.kindLabel}地址必须是 http(s):// 开头的 URL`;
      }
    }
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/settings-pools/${meta.path}${isEdit ? `/${form.id}` : ""}`, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          kind === "spider-jars" ? { name, url, md5: form.md5.trim() } : { name, url },
        ),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setFormErrors({ form: body.error ?? (isEdit ? "保存失败" : "添加失败") });
        return;
      }
      notify.success(isEdit ? "已保存" : `已添加${meta.kindLabel}：${name}`);
      openForm(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/settings-pools/${meta.path}/${deleting.id}`, {
        method: "DELETE",
      });
      if (!res.ok) return handleError(res, "删除失败");
      notify.success("已删除");
      setDeleting(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  const wallpaperRows = items.filter((item): item is WallpaperPoolItem => !("md5" in item));
  const jarRows = items.filter((item): item is SpiderJarPoolItem => "md5" in item);
  const jarColumns = makeJarColumns({
    onViewInterfaces: (item) => void openInterfaces(item),
    onCheck: (item) => void handleCheck(item),
    checkingId,
    onEdit: (item) =>
      openForm({
        mode: "edit",
        id: item.id,
        name: item.name,
        url: item.url,
        md5: item.md5 ?? "",
      }),
    onDelete: (item) => setDeleting({ id: item.id, label: item.name, profiles: item.profiles }),
  });
  const { table: jarTable } = useDataTable({
    data: jarRows,
    columns: jarColumns,
    getRowId: (item) => String(item.id),
  });

  async function handleCheck(item: SpiderJarPoolItem) {
    setCheckingId(item.id);
    try {
      const res = await fetch(`/api/settings-pools/spider-jars/${item.id}/check`, {
        method: "POST",
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        reason?: string | null;
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "检测失败");
        return;
      }
      if (body.ok) notify.success(`${item.name}：可用（${body.latencyMs}ms）`);
      else notify.warning(`${item.name}：失效（${body.reason ?? "未知原因"}）`);
      await load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "检测失败");
    } finally {
      setCheckingId(null);
    }
  }

  async function handleBatchCheck() {
    const ids = jarTable.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
    if (ids.length === 0) return;
    setBatchChecking(true);
    try {
      const res = await fetch("/api/settings-pools/spider-jars/batch/check", {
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
      const ok = (body.results ?? []).filter((r) => r.ok).length;
      notify.success(
        `已检测 ${body.checked ?? 0} 个爬虫包：${ok} 可用` +
          (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      jarTable.resetRowSelection();
      await load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "批量检测失败");
    } finally {
      setBatchChecking(false);
    }
  }

  async function handleBatchDelete() {
    const ids = jarTable.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
    if (ids.length === 0) return;
    setBatchDeleting(true);
    try {
      const res = await fetch("/api/settings-pools/spider-jars/batch/delete", {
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
        `已删除 ${body.deleted ?? 0} 个爬虫包` + (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      setBatchDeleteOpen(false);
      jarTable.resetRowSelection();
      await load();
    } finally {
      setBatchDeleting(false);
    }
  }

  if (loading) return <Spinner text={`加载${meta.title}…`} />;

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title={meta.title}
        description={meta.description}
        actions={
          <Button onClick={() => openForm({ mode: "add", ...EMPTY_FIELDS })}>
            <Plus />
            添加
          </Button>
        }
      />
      <div className="flex flex-col gap-3">
        {items.length === 0 ? (
          <StateEmpty description={meta.emptyHint} />
        ) : kind === "spider-jars" ? (
          <DataTableView
            table={jarTable}
            toolbar={
              <DataTableToolbar
                table={jarTable}
                searchPlaceholder="按名称搜索"
                searchKey="name"
                filters={[
                  {
                    columnId: "health",
                    title: "状态",
                    options: Object.entries(HEALTH_STATUS_META).map(([key, meta]) => ({
                      label: meta.label,
                      value: key,
                    })),
                    counts: jarTable.getColumn("health")?.getFacetedUniqueValues() as
                      Map<string, number> | undefined,
                  },
                ]}
              />
            }
            empty={<StateEmpty description={meta.emptyHint} />}
          >
            <DataTableBulkActions table={jarTable} entityName="爬虫包">
              <Button
                variant="secondary"
                size="sm"
                disabled={batchChecking || batchDeleting}
                onClick={() => void handleBatchCheck()}
              >
                {batchChecking ? <Loader2 className="animate-spin" /> : <Activity />}
                批量检测
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={batchDeleting || batchChecking}
                onClick={() => setBatchDeleteOpen(true)}
              >
                <Trash2 className="size-4" />
                批量删除
              </Button>
            </DataTableBulkActions>
          </DataTableView>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {wallpaperRows.map((item) => (
              <WallpaperTile
                key={item.id}
                item={item}
                onPreview={() => setPreviewing(item)}
                onEdit={() =>
                  openForm({
                    mode: "edit",
                    id: item.id,
                    name: item.name,
                    url: item.url,
                    md5: "",
                  })
                }
                onDelete={() =>
                  setDeleting({ id: item.id, label: item.name, profiles: item.profiles })
                }
              />
            ))}
          </ul>
        )}
      </div>

      {/* 新增 / 编辑弹窗 */}
      <Dialog open={form !== null} onOpenChange={(open) => !open && openForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {form?.mode === "edit" ? "编辑" : "新增"}
              {meta.kindLabel}
            </DialogTitle>
          </DialogHeader>
          {form && (
            <form onSubmit={(e) => void submitForm(e)}>
              <FieldGroup>
                <Field data-invalid={!!formErrors.name}>
                  <FieldLabel htmlFor="pool-form-name">{meta.nameLabel}</FieldLabel>
                  <Input
                    id="pool-form-name"
                    placeholder={
                      form.mode === "add"
                        ? `${meta.kindLabel}名称，如 ${kind === "wallpapers" ? "客厅默认" : "社区 jar"}`
                        : undefined
                    }
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    aria-invalid={!!formErrors.name}
                    aria-describedby={formErrors.name ? "pool-form-name-error" : undefined}
                  />
                  {formErrors.name && (
                    <FieldError id="pool-form-name-error">{formErrors.name}</FieldError>
                  )}
                </Field>
                <Field data-invalid={!!formErrors.url}>
                  <FieldLabel htmlFor="pool-form-url">{meta.urlLabel}</FieldLabel>
                  <Input
                    id="pool-form-url"
                    disabled={kind === "wallpapers" && form.mode === "edit"}
                    placeholder={
                      form.mode === "add"
                        ? `https://…/${kind === "wallpapers" ? "wallpaper.jpg" : "spider.jar"}`
                        : undefined
                    }
                    value={form.url}
                    onChange={(e) => setForm({ ...form, url: e.target.value })}
                    aria-invalid={!!formErrors.url}
                    aria-describedby={formErrors.url ? "pool-form-url-error" : undefined}
                  />
                  {formErrors.url && (
                    <FieldError id="pool-form-url-error">{formErrors.url}</FieldError>
                  )}
                </Field>
                {kind === "spider-jars" && (
                  <Field>
                    <FieldLabel htmlFor="pool-form-md5">md5（可选）</FieldLabel>
                    <Input
                      id="pool-form-md5"
                      placeholder="粘贴带 ;md5; 后缀的地址会自动解析，也可手工填写"
                      value={form.md5}
                      onChange={(e) => setForm({ ...form, md5: e.target.value })}
                    />
                  </Field>
                )}
                {formErrors.form && <FieldError>{formErrors.form}</FieldError>}
                <DialogFooter>
                  <Button type="button" variant="secondary" onClick={() => openForm(null)}>
                    取消
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy && <Spinner className="py-0" />}
                    确定
                  </Button>
                </DialogFooter>
              </FieldGroup>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* 壁纸大图预览 */}
      <WallpaperPreviewDialog
        wallpaper={previewing}
        onOpenChange={(open) => !open && setPreviewing(null)}
      />

      {/* 查看 Jar 包包含的 Java 接口 */}
      <Dialog open={viewingJar !== null} onOpenChange={(open) => !open && setViewingJar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>「{viewingJar?.name}」包含的接口</DialogTitle>
          </DialogHeader>
          {viewingLoading ? (
            <Spinner text="加载包内接口…" />
          ) : jarInterfaces.length === 0 ? (
            <StateEmpty description="该爬虫包暂无绑定的 Java 站点接口" />
          ) : (
            <ul className="divide-y divide-border rounded-base border border-border">
              {jarInterfaces.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-0.5 px-3 py-2">
                  <span className="text-sm font-medium">{entry.siteName ?? entry.name}</span>
                  <span className="truncate font-mono text-xs text-subtle">{entry.url}</span>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除确认（含引用提示） */}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={<>确认删除「{deleting?.label}」？</>}
        description={
          <>
            {deleting && deleting.profiles.length > 0 && (
              <span className="block text-warning">
                它正被 {deleting.profiles.map((p) => p.name).join("、")} 引用。
              </span>
            )}
            {meta.deleteHint}
          </>
        }
        busy={busy}
        onConfirm={() => void confirmDelete()}
      />

      {/* 批量删除确认 */}
      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title="确认批量删除？"
        description={
          <>
            将删除已选的 {jarTable.getFilteredSelectedRowModel().rows.length}{" "}
            个爬虫包；引用它们的方案 spider 将回退为空，绑定它们的 Java 接口将解除绑定。
          </>
        }
        busy={batchDeleting}
        onConfirm={() => void handleBatchDelete()}
      />
    </div>
  );
}

export default function PoolPage(props: ComponentProps<typeof PoolPagePage>) {
  return (
    <PageShell>
      <PoolPagePage {...props} />
    </PageShell>
  );
}
