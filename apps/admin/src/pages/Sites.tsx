import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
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
  LISTING_STATUS_FILTER_OPTIONS,
  NameCell,
  applyListingStatus,
  listingStatusColumn,
  listingStatusQuery,
  nextListingStatusFilter,
  listingStatusRowAction,
  notify,
  PageHeader,
  sourceColumn,
  sourcePatch,
  SourceField,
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
  columnWidth,
} from "@/components/data-table";
import {
  Check,
  ChevronsUpDown,
  CircleCheck,
  CircleMinus,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { ListingStatus, ResourceSite, Site, SpiderType } from "@tvbox-hub/shared";
import {
  JAR_LINK_SYMBOL,
  SITE_TYPES,
  SITE_TYPE_LABELS,
  SPIDER_TYPES,
  SPIDER_TYPE_LABELS,
  SPIDER_TYPE_SHORT_LABELS,
  extractHost,
  inferSpiderType,
} from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ResourceSiteDetailDialog } from "@/components/resource-site-detail-dialog";
import { SiteIcon } from "@/components/site-icon";
import { ExternalLink } from "@/components/external-link";
import { siteTypeFacetConfig } from "@/components/type-tree-filter";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

const TYPE_OPTIONS = SITE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${SITE_TYPE_LABELS[t]}`,
}));

const SPIDER_OPTIONS = SPIDER_TYPES.map((t) => ({
  value: t,
  label: SPIDER_TYPE_LABELS[t],
}));

const URL_PATTERN = /^https?:\/\/.+/i;

/** 已绑定站点默认的提示文案：最多列出 3 个站点，其余汇总为「等 N 个」 */
function formatDefaultBoundSites(sites: Array<{ id: number; name: string }>): string {
  const prompts = sites.slice(0, 3).map((site) => `该接口已绑定为站点「${site.name}」的默认接口`);
  return sites.length > 3 ? `${prompts.join("；")}；等 ${sites.length} 个` : prompts.join("；");
}

interface SiteFormState {
  name: string;
  type: string;
  url: string;
  remark: string;
  ext: string;
  /** "none" = 未绑定 Jar 包；否则为 Jar 包 id 字符串 */
  jarId: string;
  spiderType: SpiderType;
  siteId: string;
  /** 来源：见 SourceField 的取值约定 */
  source: string;
}

interface JarOption {
  id: number;
  name: string;
  url: string;
}

const EMPTY_FORM: SiteFormState = {
  name: "",
  type: "1",
  url: "",
  remark: "",
  ext: "",
  jarId: "none",
  spiderType: "unknown",
  siteId: "none",
  source: sourceToFormValue({ kind: "manual", ref: null, name: null }),
};

function SitesPage() {
  const [items, setItems] = useState<Site[]>([]);
  const [siteOptions, setSiteOptions] = useState<ResourceSite[]>([]);
  const [jarOptions, setJarOptions] = useState<JarOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [siteNameFilter, setSiteNameFilter] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<number[]>([]);
  const [selectedSpiderTypes, setSelectedSpiderTypes] = useState<SpiderType[]>([]);
  const [listingFilter, setListingFilter] = useState<ListingStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  /** 「所属站点」列默认隐藏以给地址列留足宽度，视图菜单可开启（#213）；#190 按所属站点筛选不受影响 */
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({ site: false });
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 20,
  });

  const [editing, setEditing] = useState<Site | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<SiteFormState>(EMPTY_FORM);
  const [spiderTypeTouched, setSpiderTypeTouched] = useState(false);
  const [formErrors, setFormErrors] = useState<
    Partial<Record<keyof SiteFormState | "form", string>>
  >({});
  const [sitePickerOpen, setSitePickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Site | null>(null);
  const [delistConfirm, setDelistConfirm] = useState<{
    ids: number[];
    boundSites: Array<{ id: number; name: string }>;
  } | null>(null);
  const [detailSiteId, setDetailSiteId] = useState<number | null>(null);

  /** Jar 包只对 Java 站点接口（type=3 且 spiderType=java）有意义 */
  const isJavaSite = form.type === "3" && form.spiderType === "java";

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    if (siteNameFilter.trim()) p.set("siteName", siteNameFilter.trim());
    selectedTypes.forEach((t) => p.append("type", String(t)));
    selectedSpiderTypes.forEach((s) => p.append("spiderType", s));
    const listingStatus = listingStatusQuery(listingFilter);
    if (listingStatus) p.set("listingStatus", listingStatus);
    return p.toString();
  }, [search, siteNameFilter, selectedTypes, selectedSpiderTypes, listingFilter]);

  /** Jar 包 id → 名称，供 Java 接口地址列展示所属 Jar */
  const jarNameById = useMemo(
    () => new Map(jarOptions.map((jar) => [jar.id, jar.name] as const)),
    [jarOptions],
  );

  /** 资源站 id → 图标地址，供「所属站点」列在名称前展示 favicon */
  const siteIconById = useMemo(
    () => new Map(siteOptions.map((site) => [site.id, site.iconUrl] as const)),
    [siteOptions],
  );

  /** 所属站点选择框当前选中项文案 */
  const selectedSiteLabel = useMemo(() => {
    if (form.siteId === "none") return "不关联";
    const site = siteOptions.find((o) => String(o.id) === form.siteId);
    return site ? `${site.name}（${site.host}）` : `站点 #${form.siteId}`;
  }, [form.siteId, siteOptions]);

  /** 按接口地址的 host 自动匹配资源站，未命中时保持原值并提示 */
  function handleAutoMatchSite() {
    const host = extractHost(form.url)?.toLowerCase();
    if (!host) {
      setFormErrors((prev) => ({ ...prev, url: "请先填写合法的接口地址" }));
      return;
    }
    const matched = siteOptions.find((site) => site.host.toLowerCase() === host);
    if (!matched) {
      notify.warning(`未找到 host 为 ${host} 的站点`);
      return;
    }
    setForm((prev) => ({ ...prev, siteId: String(matched.id) }));
    notify.success(`已匹配站点「${matched.name}」`);
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/sites?${queryParams}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Site[] };
      setItems(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载站点接口列表失败");
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  const loadSiteOptions = useCallback(async () => {
    try {
      const res = await fetch("/api/resource-sites");
      if (!res.ok) return;
      const body = (await res.json()) as { items: ResourceSite[] };
      setSiteOptions(body.items ?? []);
    } catch {
      // 站点选项加载失败不阻断接口列表
    }
  }, []);

  const loadJarOptions = useCallback(async () => {
    try {
      const res = await fetch("/api/settings-pools");
      if (!res.ok) return;
      const body = (await res.json()) as { spiderJars: JarOption[] };
      setJarOptions(body.spiderJars ?? []);
    } catch {
      // Jar 包选项加载失败不阻断接口列表
    }
  }, []);

  useEffect(() => {
    void load();
    void loadSiteOptions();
    void loadJarOptions();
  }, [load, loadSiteOptions, loadJarOptions]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setSpiderTypeTouched(false);
    setFormErrors({});
    setFormOpen(true);
  }

  function openEdit(site: Site) {
    setEditing(site);
    setForm({
      name: site.name,
      type: String(site.type),
      url: site.url,
      remark: site.remark ?? "",
      ext: site.ext ?? "",
      jarId: site.jarId ? String(site.jarId) : "none",
      spiderType: site.spiderType ?? inferSpiderType(site.url),
      siteId: site.siteId ? String(site.siteId) : "none",
      source: sourceToFormValue(site.source),
    });
    setSpiderTypeTouched(false);
    setFormErrors({});
    setFormOpen(true);
  }

  function refreshSpiderType(type: string, url: string, touched: boolean) {
    if (type !== "3" || touched) return;
    const inferred = inferSpiderType(url);
    setForm((prev) => (prev.spiderType === inferred ? prev : { ...prev, spiderType: inferred }));
  }

  function validateForm(): boolean {
    const errors: typeof formErrors = {};
    if (!form.name.trim()) errors.name = "请输入站点名称";
    if (!form.url.trim()) errors.url = "请输入接口地址";
    else if (form.type !== "3" && !URL_PATTERN.test(form.url.trim())) {
      errors.url = "必须是 http(s):// 开头的 URL";
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving || !validateForm()) return;
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/sites/${editing.id}` : "/api/sites", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          type: Number(form.type),
          url: form.url.trim(),
          remark: form.remark.trim() || undefined,
          ext: form.ext.trim() || null,
          jarId: isJavaSite && form.jarId !== "none" ? Number(form.jarId) : null,
          spiderType: form.type === "3" ? form.spiderType : null,
          siteId: form.siteId === "none" ? null : Number(form.siteId),
          ...sourcePatch(editing?.source, form.source),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFormErrors({ form: body.error ?? "保存失败" });
        return;
      }
      notify.success(editing ? "站点接口已更新" : "站点接口已添加");
      setFormOpen(false);
      setEditing(null);
      await load();
      void loadSiteOptions();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(site: Site) {
    const res = await fetch(`/api/sites/${site.id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      notify.error(body.error ?? "删除失败");
      return;
    }
    notify.success("站点接口已删除");
    await load();
    void loadSiteOptions();
  }

  const source = sourceColumn<Site>();
  const timestamps = timestampsColumn<Site>();

  const columns: ColumnDef<Site>[] = [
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
      accessorKey: "type",
      header: ({ column }) => <DataTableColumnHeader column={column} title="类型" />,
      cell: ({ row }) => {
        const site = row.original;
        return (
          <Badge variant="outline">
            {site.type} · {SITE_TYPE_LABELS[site.type]}
            {site.type === 3 &&
              ` / ${site.spiderType ? SPIDER_TYPE_SHORT_LABELS[site.spiderType] : "未分类"}`}
          </Badge>
        );
      },
      enableSorting: false,
      meta: { label: "类型", className: columnWidth.short },
    },
    {
      accessorKey: "url",
      header: ({ column }) => <DataTableColumnHeader column={column} title="地址" />,
      cell: ({ row }) => {
        const site = row.original;
        return (
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate">
              {/^https?:\/\//i.test(site.url) ? (
                <ExternalLink
                  href={site.url}
                  className="block truncate text-xs text-muted-foreground"
                />
              ) : (
                site.url
              )}
            </span>
            {site.spiderType === "java" && (
              <span className="shrink-0 text-subtle">
                <span aria-hidden>{JAR_LINK_SYMBOL}</span> 爬虫包:{" "}
                {site.jarId ? (jarNameById.get(site.jarId) ?? "已失效") : "未绑定"}
              </span>
            )}
          </div>
        );
      },
      enableSorting: false,
      meta: {
        label: "地址",
        className: columnWidth.address,
        thClassName: "min-w-64",
        tdClassName: "min-w-64 truncate font-mono text-xs text-muted-foreground",
      },
    },
    {
      id: "site",
      accessorFn: (site) => site.siteName ?? "",
      header: ({ column }) => <DataTableColumnHeader column={column} title="所属站点" />,
      cell: ({ row }) => {
        const site = row.original;
        return site.siteId ? (
          <Button
            variant="link"
            className="h-auto justify-start p-0 font-medium"
            onClick={() => setDetailSiteId(site.siteId!)}
            title="查看站点详情"
          >
            <span className="inline-flex items-center gap-1.5">
              <SiteIcon
                url={site.siteId ? (siteIconById.get(site.siteId) ?? null) : null}
                name={site.siteName ?? `站点 #${site.siteId}`}
              />
              {site.siteName ?? `站点 #${site.siteId}`}
            </span>
          </Button>
        ) : (
          <span className="text-subtle">未关联</span>
        );
      },
      enableSorting: false,
      meta: { label: "所属站点", className: columnWidth.owner, tdClassName: "truncate text-sm" },
    },
    listingStatusColumn<Site>(),
    {
      ...source,
      meta: { ...source.meta, className: columnWidth.short },
    },
    {
      ...timestamps,
      meta: { ...timestamps.meta, className: columnWidth.short },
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
              { label: "编辑", icon: Pencil, onSelect: () => openEdit(site) },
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
  const batchDeleteIds = table.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
  const boundByDelete = deleteTarget
    ? siteOptions.filter((site) => site.defaultInterfaceId === deleteTarget.id)
    : [];
  const boundByBatchDelete = siteOptions.filter(
    (site) => site.defaultInterfaceId !== null && batchDeleteIds.includes(site.defaultInterfaceId),
  );

  // 筛选条件变化时回到第一页并清空勾选
  useEffect(() => {
    table.setPageIndex(0);
    table.resetRowSelection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, siteNameFilter, selectedTypes, selectedSpiderTypes, listingFilter]);

  // 数据变少时修正越界的页码
  useEffect(() => {
    if (pageCount > 0 && pagination.pageIndex >= pageCount) {
      table.setPageIndex(pageCount - 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, pagination.pageIndex]);

  const refreshAfterListingStatus = useLatestCallback(async () => {
    table.resetRowSelection();
    await load();
  });

  async function executeListingStatus(ids: number[], status: ListingStatus) {
    const endpoint = "/api/sites/batch/listing-status";
    await applyListingStatus({
      endpoint,
      ids,
      status,
      entityName: "接口",
      onDone: refreshAfterListingStatus,
      onUndo: async () => {
        await applyListingStatus({
          endpoint,
          ids,
          status: status === "listed" ? "unlisted" : "listed",
          entityName: "接口",
          onDone: refreshAfterListingStatus,
        });
      },
    });
  }

  async function handleListingStatus(ids: number[], status: ListingStatus) {
    // 下架默认接口时不得静默：先在确认弹窗提示已绑定站点默认，站点上架状态不受影响
    if (status === "unlisted") {
      const boundSites = siteOptions.filter(
        (site) => site.defaultInterfaceId !== null && ids.includes(site.defaultInterfaceId),
      );
      if (boundSites.length > 0) {
        setDelistConfirm({ ids, boundSites });
        return;
      }
    }
    await executeListingStatus(ids, status);
  }

  async function handleBatchDelete() {
    const ids = table.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
    if (ids.length === 0) return;
    setBatchBusy(true);
    try {
      const res = await fetch("/api/sites/batch/delete", {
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
        `已删除 ${body.deleted ?? 0} 个接口` + (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      setBatchDeleteOpen(false);
      table.resetRowSelection();
      await load();
      void loadSiteOptions();
    } finally {
      setBatchBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="影视接口"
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
        empty={<StateEmpty description="还没有站点接口——点右上角「添加」" />}
        toolbar={
          <DataTableToolbar
            table={table}
            searchPlaceholder="按名称或地址搜索"
            searchValue={search}
            onSearchChange={setSearch}
            filters={[
              {
                columnId: "site",
                title: "所属站点",
                options: [],
                value: siteNameFilter.trim() ? [siteNameFilter.trim()] : [],
                onValueChange: (values) => {
                  setSiteNameFilter(values[0] ?? "");
                  table.resetRowSelection();
                },
                renderContent: ({ selected, applyValues }) => (
                  <div className="flex flex-col gap-2">
                    <Input
                      aria-label="按所属站点名称筛选"
                      placeholder="输入站点名称模糊匹配"
                      value={siteNameFilter}
                      onChange={(event) => setSiteNameFilter(event.target.value)}
                      className="h-8"
                    />
                    {selected.size > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="w-full justify-start"
                        onClick={() => applyValues([])}
                      >
                        清除筛选
                      </Button>
                    )}
                  </div>
                ),
              },
              siteTypeFacetConfig({
                selectedTypes,
                selectedSpiderTypes,
                onChange: (types, spiderTypes) => {
                  setSelectedTypes(types);
                  setSelectedSpiderTypes(spiderTypes);
                },
              }),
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
      >
        <DataTableBulkActions table={table} entityName="接口">
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void handleListingStatus(
                table.getFilteredSelectedRowModel().rows.map((row) => row.original.id),
                "listed",
              )
            }
          >
            <CircleCheck className="size-4" />
            批量上架
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void handleListingStatus(
                table.getFilteredSelectedRowModel().rows.map((row) => row.original.id),
                "unlisted",
              )
            }
          >
            <CircleMinus className="size-4" />
            批量下架
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={batchBusy}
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
          if (!open) {
            setEditing(null);
            setSitePickerOpen(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑站点接口" : "添加站点接口"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave}>
            <FieldGroup>
              <Field data-invalid={!!formErrors.name}>
                <FieldLabel htmlFor="site-name">名称</FieldLabel>
                <Input
                  id="site-name"
                  placeholder="如：示例采集站"
                  maxLength={100}
                  value={form.name}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    if (formErrors.name) {
                      setFormErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                  aria-invalid={!!formErrors.name}
                  aria-describedby={formErrors.name ? "site-name-error" : undefined}
                />
                {formErrors.name && <FieldError id="site-name-error">{formErrors.name}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="site-owner">所属站点</FieldLabel>
                <div className="flex items-center gap-2">
                  <Popover open={sitePickerOpen} onOpenChange={setSitePickerOpen}>
                    <div className="group/site-owner relative min-w-0 flex-1">
                      <PopoverTrigger asChild>
                        <Button
                          id="site-owner"
                          type="button"
                          variant="outline"
                          role="combobox"
                          aria-expanded={sitePickerOpen}
                          className={
                            form.siteId === "none"
                              ? "h-8 w-full justify-between px-3 font-normal"
                              : "h-8 w-full justify-between pr-9 pl-3 font-normal"
                          }
                        >
                          <span
                            className={
                              form.siteId === "none" ? "truncate text-muted-foreground" : "truncate"
                            }
                          >
                            {selectedSiteLabel}
                          </span>
                          <ChevronsUpDown
                            className={
                              form.siteId === "none"
                                ? "size-4 opacity-50"
                                : "size-4 opacity-50 group-hover/site-owner:invisible"
                            }
                          />
                        </Button>
                      </PopoverTrigger>
                      {form.siteId !== "none" && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="absolute top-1/2 right-2 hidden size-6 -translate-y-1/2 group-hover/site-owner:inline-flex"
                          aria-label="清除所属站点（设为不关联）"
                          title="清除所属站点（设为不关联）"
                          onClick={() => setForm((prev) => ({ ...prev, siteId: "none" }))}
                        >
                          <X className="size-3.5" />
                        </Button>
                      )}
                    </div>
                    <PopoverContent
                      className="w-(--radix-popover-trigger-width) min-w-64 p-0"
                      align="start"
                    >
                      <Command>
                        <CommandInput placeholder="搜索站点名称或域名…" />
                        <CommandList>
                          <CommandEmpty>无匹配站点</CommandEmpty>
                          <CommandGroup>
                            {siteOptions.map((site) => (
                              <CommandItem
                                key={site.id}
                                value={String(site.id)}
                                keywords={[site.name, site.host]}
                                data-checked={form.siteId === String(site.id)}
                                onSelect={() => {
                                  setForm((prev) => ({ ...prev, siteId: String(site.id) }));
                                  setSitePickerOpen(false);
                                }}
                              >
                                <Check
                                  className={
                                    form.siteId === String(site.id) ? "size-4" : "size-4 invisible"
                                  }
                                />
                                <span className="truncate">
                                  {site.name}（{site.host}）
                                </span>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={handleAutoMatchSite}
                  >
                    按 host 匹配
                  </Button>
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor="site-type">类型</FieldLabel>
                <Select
                  value={form.type}
                  onValueChange={(v) => {
                    setForm({ ...form, type: v });
                    setSpiderTypeTouched(false);
                    refreshSpiderType(v, form.url, false);
                  }}
                >
                  <SelectTrigger id="site-type" className="w-full">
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
              </Field>
              {form.type === "3" && (
                <Field>
                  <FieldLabel htmlFor="site-spider-type">爬虫类型</FieldLabel>
                  <Select
                    value={form.spiderType}
                    onValueChange={(v) => {
                      setSpiderTypeTouched(true);
                      setForm({ ...form, spiderType: v as SpiderType });
                    }}
                  >
                    <SelectTrigger id="site-spider-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SPIDER_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Field data-invalid={!!formErrors.url}>
                <FieldLabel htmlFor="site-url">接口地址</FieldLabel>
                <Input
                  id="site-url"
                  placeholder="https://example.com/api.php/provide/vod"
                  value={form.url}
                  onChange={(e) => {
                    setForm({ ...form, url: e.target.value });
                    if (formErrors.url) {
                      setFormErrors((prev) => ({ ...prev, url: undefined }));
                    }
                    refreshSpiderType(form.type, e.target.value, spiderTypeTouched);
                  }}
                  aria-invalid={!!formErrors.url}
                  aria-describedby={formErrors.url ? "site-url-error" : undefined}
                />
                {formErrors.url && <FieldError id="site-url-error">{formErrors.url}</FieldError>}
              </Field>
              <SourceField
                id="site-source"
                value={form.source}
                onChange={(value) => setForm((prev) => ({ ...prev, source: value }))}
                allowUnset={editing !== null}
              />
              <Field>
                <FieldLabel htmlFor="site-remark">备注</FieldLabel>
                <Textarea
                  id="site-remark"
                  rows={2}
                  maxLength={500}
                  value={form.remark}
                  onChange={(e) => setForm({ ...form, remark: e.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="site-ext">扩展参数（ext）</FieldLabel>
                <Textarea
                  id="site-ext"
                  rows={2}
                  maxLength={2000}
                  value={form.ext}
                  onChange={(e) => setForm({ ...form, ext: e.target.value })}
                />
              </Field>
              {isJavaSite && (
                <Field>
                  <FieldLabel htmlFor="site-jar">绑定的爬虫包（Java 爬虫源）</FieldLabel>
                  <Select value={form.jarId} onValueChange={(v) => setForm({ ...form, jarId: v })}>
                    <SelectTrigger id="site-jar">
                      <SelectValue placeholder="不绑定" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">不绑定</SelectItem>
                      {jarOptions.map((jar) => (
                        <SelectItem key={jar.id} value={String(jar.id)}>
                          {jar.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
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
        title="确认删除该站点接口？"
        description={
          <>
            删除后将从所有方案成员中移除；所属站点的检测记录不受影响。
            {boundByDelete.length > 0 && (
              <span className="mt-2 block font-medium text-destructive">
                {formatDefaultBoundSites(boundByDelete)}
              </span>
            )}
          </>
        }
        onConfirm={() => void handleDelete(deleteTarget!)}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title="确认批量删除？"
        description={
          <>
            将删除已选的 {batchDeleteIds.length} 个站点接口，并从所有方案中移除。
            {boundByBatchDelete.length > 0 && (
              <span className="mt-2 block font-medium text-destructive">
                {formatDefaultBoundSites(boundByBatchDelete)}
              </span>
            )}
          </>
        }
        busy={batchBusy}
        onConfirm={() => void handleBatchDelete()}
      />

      <ConfirmDialog
        open={delistConfirm !== null}
        onOpenChange={(open) => !open && setDelistConfirm(null)}
        title={
          delistConfirm && delistConfirm.ids.length > 1 ? "确认批量下架？" : "确认下架该接口？"
        }
        description={
          <>
            下架后该接口不能再被添加到方案；已在方案中的成员仍会输出，如需移除请在方案中删除。
            {delistConfirm && (
              <span className="mt-2 block font-medium text-destructive">
                {formatDefaultBoundSites(delistConfirm.boundSites)}
              </span>
            )}
          </>
        }
        onConfirm={() => {
          const ids = delistConfirm?.ids;
          setDelistConfirm(null);
          if (ids) void executeListingStatus(ids, "unlisted");
        }}
      />

      <ResourceSiteDetailDialog siteId={detailSiteId} onClose={() => setDetailSiteId(null)} />
    </div>
  );
}

export default function Sites() {
  return (
    <PageShell>
      <SitesPage />
    </PageShell>
  );
}
