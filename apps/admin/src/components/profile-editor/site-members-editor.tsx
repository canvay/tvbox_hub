import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeftRight, GripVertical, Plus, Settings, Trash2 } from "lucide-react";
import type { ResourceSite, Site } from "@tvbox-hub/shared";
import { JAR_LINK_SYMBOL } from "@tvbox-hub/shared";
import { ConfirmDialog, StateEmpty, TwoLineNameCell } from "@/components/common";
import {
  DataTableBulkActions,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  columnWidth,
  useDataTable,
} from "@/components/data-table";
import { Section } from "@/components/profile-editor/section";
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** 表格中二态勾选直接编辑的开关列（#193） */
export type SiteSwitchFlag = "searchable" | "quickSearch" | "hide";

const SITE_SWITCH_FLAGS: Array<{
  id: SiteSwitchFlag;
  label: string;
  hint: string;
  fallback: "0" | "1";
}> = [
  { id: "searchable", label: "全局搜索", hint: "勾选参与全局搜索（默认：是）", fallback: "1" },
  { id: "quickSearch", label: "快捷搜索", hint: "勾选支持快捷搜索（默认：是）", fallback: "1" },
  { id: "hide", label: "菜单隐藏", hint: "勾选在多站点列表中隐藏（默认：否）", fallback: "0" },
];

/** 开关覆盖项的生效值：空串按继承默认值解析，1 = 是，0 = 否 */
function switchChecked(value: string | undefined, fallback: "0" | "1"): boolean {
  return (value || fallback) === "1";
}

type SiteOverrideFlags = {
  searchable: string;
  quickSearch: string;
  hide: string;
};

interface SiteEditRow {
  id: number;
  name: string;
  siteName?: string;
  resourceSiteId: number | null;
  url: string;
  listingStatus: Site["listingStatus"];
  jarLabel?: string;
  searchable: boolean;
  quickSearch: boolean;
  hide: boolean;
}

function togglePendingList(list: number[], id: number): number[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

/** 方案「影视站点」编辑表格：勾选批量移除、拖拽排序、点击接口切换弹窗、右侧抽屉添加站点 */
export function SiteMembersEditor({
  siteIds,
  sites,
  resourceSites,
  spiderJars,
  siteOverrides,
  onSiteIdsChange,
  onSwapInterface,
  onOpenOverride,
  onSiteOverrideFlagChange,
}: {
  siteIds: Set<number>;
  sites: Site[];
  resourceSites: ResourceSite[];
  spiderJars: Array<{ id: number; name: string; url: string }>;
  siteOverrides: Record<number, SiteOverrideFlags>;
  onSiteIdsChange: (next: Set<number>) => void;
  onSwapInterface: (oldId: number, newId: number) => void;
  onOpenOverride: (siteId: number) => void;
  onSiteOverrideFlagChange: (siteId: number, flag: SiteSwitchFlag, value: "0" | "1") => void;
}) {
  /** 搜索词仅作用于当前组件内的站点成员表格，不共享给频道列表等其他区块（#192） */
  const [search, setSearch] = useState("");
  const [dragSiteId, setDragSiteId] = useState<number | null>(null);
  const dragSiteIdRef = useRef<number | null>(null);
  const [dropTargetId, setDropTargetId] = useState<number | null>(null);
  const [batchRemoveOpen, setBatchRemoveOpen] = useState(false);

  /* 接口切换弹窗 */
  const [swapTarget, setSwapTarget] = useState<SiteEditRow | null>(null);
  const [swapChoice, setSwapChoice] = useState<number | null>(null);

  /* 添加抽屉 */
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"library" | "unmanaged">("library");
  const [drawerQuery, setDrawerQuery] = useState("");
  const [pendingLibrary, setPendingLibrary] = useState<number[]>([]);
  const [pendingUnmanaged, setPendingUnmanaged] = useState<number[]>([]);

  const siteById = useMemo(
    () => new Map<number, Site>(sites.map((s) => [s.id, s] as const)),
    [sites],
  );
  const jarNameById = useMemo(
    () => new Map(spiderJars.map((j) => [j.id, j.name] as const)),
    [spiderJars],
  );
  /** 各所属站点的上架接口数量（#191：仅超过 1 个上架接口时才出现切换按钮） */
  const listedInterfaceCountByResourceSite = useMemo(() => {
    const counts = new Map<number, number>();
    for (const s of sites) {
      if (s.siteId == null || s.listingStatus !== "listed") continue;
      counts.set(s.siteId, (counts.get(s.siteId) ?? 0) + 1);
    }
    return counts;
  }, [sites]);

  const rows: SiteEditRow[] = useMemo(
    () =>
      [...siteIds].map((id) => {
        const s = siteById.get(id);
        const override = siteOverrides[id];
        return {
          id,
          name: s?.name ?? `站点 #${id}（已删除）`,
          siteName: s?.siteName ?? undefined,
          resourceSiteId: s?.siteId ?? null,
          url: s?.url ?? "",
          listingStatus: s?.listingStatus ?? "unlisted",
          jarLabel:
            s?.spiderType === "java"
              ? `${JAR_LINK_SYMBOL} 爬虫包: ${
                  s.jarId ? (jarNameById.get(s.jarId) ?? "已失效") : "未绑定"
                }`
              : undefined,
          searchable: switchChecked(override?.searchable, "1"),
          quickSearch: switchChecked(override?.quickSearch, "1"),
          hide: switchChecked(override?.hide, "0"),
        };
      }),
    [siteIds, siteById, jarNameById, siteOverrides],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        (row.siteName ?? "").toLowerCase().includes(q) ||
        row.url.toLowerCase().includes(q),
    );
  }, [rows, search]);

  /** 切换接口弹窗：候选仅上架接口；当前已下架接口保留显示并标记为不可选 */
  const swapCandidates = useMemo(() => {
    if (swapTarget?.resourceSiteId == null) return [];
    return sites
      .filter((s) => s.siteId === swapTarget.resourceSiteId)
      .filter((s) => s.listingStatus === "listed" || s.id === swapTarget.id)
      .sort((a, b) => a.id - b.id);
  }, [sites, swapTarget]);
  const swapListedCount = useMemo(
    () => swapCandidates.filter((s) => s.listingStatus === "listed").length,
    [swapCandidates],
  );

  /**
   * 站点库可选接口：只有「站点上架 且 至少一个已上架接口」才可添加（#188）。
   * 默认接口已下架时，取该站点下其他已上架接口中 id 最小（创建最早）的一个（#187）。
   */
  const libraryChoiceByResourceSite = useMemo(() => {
    const entriesByResourceSite = new Map<number, Site[]>();
    for (const s of sites) {
      if (s.siteId == null) continue;
      const list = entriesByResourceSite.get(s.siteId) ?? [];
      list.push(s);
      entriesByResourceSite.set(s.siteId, list);
    }
    const map = new Map<number, { interfaceId?: number; reason?: "站点未上架" | "无已上架接口" }>();
    for (const resource of resourceSites) {
      if (resource.listingStatus !== "listed") {
        map.set(resource.id, { reason: "站点未上架" });
        continue;
      }
      const entries = (entriesByResourceSite.get(resource.id) ?? []).sort((a, b) => a.id - b.id);
      const defaultEntry = entries.find((entry) => entry.id === resource.defaultInterfaceId);
      const chosen =
        defaultEntry?.listingStatus === "listed"
          ? defaultEntry.id
          : entries.find((entry) => entry.listingStatus === "listed")?.id;
      map.set(
        resource.id,
        chosen !== undefined ? { interfaceId: chosen } : { reason: "无已上架接口" },
      );
    }
    return map;
  }, [sites, resourceSites]);

  const addedResourceSiteIds = useMemo(() => {
    const set = new Set<number>();
    for (const id of siteIds) {
      const resourceSiteId = siteById.get(id)?.siteId;
      if (resourceSiteId != null) set.add(resourceSiteId);
    }
    return set;
  }, [siteIds, siteById]);

  function handleReorder(sourceId: number, targetId: number) {
    if (sourceId === targetId) return;
    const ids = [...siteIds];
    const from = ids.indexOf(sourceId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1);
    ids.splice(to, 0, sourceId);
    onSiteIdsChange(new Set(ids));
  }

  function removeSites(idsToRemove: number[]) {
    if (idsToRemove.length === 0) return;
    const removeSet = new Set(idsToRemove);
    onSiteIdsChange(new Set([...siteIds].filter((id) => !removeSet.has(id))));
    table.resetRowSelection();
  }

  function openSwap(row: SiteEditRow) {
    if (row.resourceSiteId == null) return;
    setSwapTarget(row);
    // 当前接口已下架时不可继续作为候选项，需要显式选择其他已上架接口
    setSwapChoice(row.listingStatus === "listed" ? row.id : null);
  }

  /** 指针拖动：克隆整行做绝对定位浮层跟随鼠标，松开时按 elementFromPoint 找目标行重排 */
  function startSiteDrag(event: ReactPointerEvent<HTMLSpanElement>, siteId: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    const row = event.currentTarget.closest("[data-testid^='site-row-']");
    if (!row) return;
    const rect = row.getBoundingClientRect();
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.style.position = "fixed";
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.zIndex = "9999";
    ghost.style.pointerEvents = "none";
    ghost.style.opacity = "0.9";
    document.body.appendChild(ghost);

    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    dragSiteIdRef.current = siteId;
    setDragSiteId(siteId);
    document.body.style.userSelect = "none";

    const targetAt = (x: number, y: number): number | null => {
      const targetRow = document.elementFromPoint(x, y)?.closest("[data-testid^='site-row-']");
      const testId = targetRow?.getAttribute("data-testid");
      return testId?.startsWith("site-row-") ? Number(testId.slice(9)) : null;
    };

    const handleMove = (ev: PointerEvent) => {
      ghost.style.left = `${ev.clientX - offsetX}px`;
      ghost.style.top = `${ev.clientY - offsetY}px`;
      const target = targetAt(ev.clientX, ev.clientY);
      setDropTargetId(target !== null && target !== siteId ? target : null);
    };
    const handleUp = (ev: PointerEvent) => {
      const target = targetAt(ev.clientX, ev.clientY);
      if (target !== null && target !== siteId) handleReorder(siteId, target);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      ghost.remove();
      document.body.style.userSelect = "";
      dragSiteIdRef.current = null;
      setDragSiteId(null);
      setDropTargetId(null);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  function confirmSwap() {
    if (
      !swapTarget ||
      swapChoice === null ||
      swapChoice === swapTarget.id ||
      siteById.get(swapChoice)?.listingStatus !== "listed"
    ) {
      return;
    }
    onSwapInterface(swapTarget.id, swapChoice);
    setSwapTarget(null);
    setSwapChoice(null);
  }

  function openDrawer() {
    setDrawerTab("library");
    setDrawerQuery("");
    setPendingLibrary([]);
    setPendingUnmanaged([]);
    setDrawerOpen(true);
  }

  function confirmDrawerAdd() {
    const idsToAdd: number[] = [];
    for (const resourceSiteId of pendingLibrary) {
      const interfaceId = libraryChoiceByResourceSite.get(resourceSiteId)?.interfaceId;
      if (interfaceId !== undefined) idsToAdd.push(interfaceId);
    }
    idsToAdd.push(...pendingUnmanaged.filter((id) => siteById.get(id)?.listingStatus === "listed"));
    if (idsToAdd.length === 0) return;
    const next = new Set(siteIds);
    for (const id of idsToAdd) next.add(id);
    onSiteIdsChange(next);
    setDrawerOpen(false);
  }

  const columns: ColumnDef<SiteEditRow>[] = [
    {
      id: "drag",
      header: () => null,
      meta: { className: "w-8", tdClassName: "px-2" },
      cell: ({ row }) => (
        <span
          title="拖动调整顺序"
          aria-label={`拖动排序 ${row.original.name}`}
          onPointerDown={(event) => startSiteDrag(event, row.original.id)}
          className="inline-flex cursor-grab text-subtle active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </span>
      ),
      enableSorting: false,
      enableHiding: false,
    },
    {
      id: "select",
      header: ({ table }) => (
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && "indeterminate")
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="全选站点"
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
      id: "name",
      accessorFn: (row) => `${row.name} ${row.siteName ?? ""}`,
      header: "名称",
      cell: ({ row }) => (
        <TwoLineNameCell name={row.original.name} subtitle={row.original.siteName} />
      ),
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate" },
    },
    {
      id: "interface",
      accessorFn: (row) => row.url,
      header: "接口",
      cell: ({ row }) => {
        const listedCount =
          row.original.resourceSiteId == null
            ? 0
            : (listedInterfaceCountByResourceSite.get(row.original.resourceSiteId) ?? 0);
        const canSwap = listedCount > 1 && row.original.url !== "";
        const content = (
          <>
            <span className="min-w-0 flex-1 truncate">{row.original.url || "—"}</span>
            {row.original.jarLabel && (
              <span className="shrink-0 text-subtle">{row.original.jarLabel}</span>
            )}
            {canSwap && <ArrowLeftRight className="size-3.5 shrink-0 text-subtle" />}
          </>
        );
        const cellClass =
          "flex w-full min-w-0 items-center gap-2 overflow-hidden px-2 py-2 text-left font-mono text-xs text-muted-foreground";
        return canSwap ? (
          <button
            type="button"
            aria-label={`切换接口 ${row.original.name}`}
            title="点击切换站点接口"
            data-testid={`site-interface-${row.original.id}`}
            onClick={() => openSwap(row.original)}
            className={cn(
              cellClass,
              "absolute inset-0 cursor-pointer rounded-sm hover:bg-primary/10 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            )}
          >
            {content}
          </button>
        ) : (
          <div className={cellClass}>{content}</div>
        );
      },
      meta: {
        label: "接口",
        className: columnWidth.address,
        tdClassName: "relative max-w-0 p-0 font-mono text-xs text-muted-foreground",
      },
    },
    ...SITE_SWITCH_FLAGS.map(({ id, label, hint }): ColumnDef<SiteEditRow> => ({
      id,
      accessorFn: (row) => row[id],
      header: () => (
        <div className="text-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-help">{label}</span>
            </TooltipTrigger>
            <TooltipContent>{hint}</TooltipContent>
          </Tooltip>
        </div>
      ),
      cell: ({ row }) => {
        const inputId = `site-switch-${id}-${row.original.id}`;
        return (
          <label
            htmlFor={inputId}
            title={hint}
            data-testid={`site-switch-hit-${id}-${row.original.id}`}
            className="mx-auto flex size-6 cursor-pointer items-center justify-center rounded-sm hover:bg-muted"
          >
            <Checkbox
              id={inputId}
              checked={row.original[id]}
              data-testid={`site-switch-${id}-${row.original.id}`}
              aria-label={`${label} ${row.original.name}`}
              onCheckedChange={(value) =>
                onSiteOverrideFlagChange(row.original.id, id, value === true ? "1" : "0")
              }
            />
          </label>
        );
      },
      meta: { label, className: "w-24 text-center", tdClassName: "text-center" },
    })),
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => (
        <DataTableRowActions
          label={`操作 ${row.original.name}`}
          actions={[
            {
              label: "站点设置",
              icon: Settings,
              onSelect: () => onOpenOverride(row.original.id),
            },
            {
              label: "移除",
              icon: Trash2,
              destructive: true,
              onSelect: () => removeSites([row.original.id]),
            },
          ]}
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({
    data: filteredRows,
    columns,
    getRowId: (row) => String(row.id),
    initialPageSize: Number.MAX_SAFE_INTEGER,
  });

  const selectedRows = table.getFilteredSelectedRowModel().rows;
  const selectedIds = selectedRows.map((row) => row.original.id);

  /* 抽屉关闭时清理搜索词，避免下次打开残留 */
  useEffect(() => {
    if (!drawerOpen) setDrawerQuery("");
  }, [drawerOpen]);

  const libraryQuery = drawerQuery.trim().toLowerCase();
  const filteredLibrary = resourceSites.filter((resource) => {
    if (!libraryQuery) return true;
    return (
      resource.name.toLowerCase().includes(libraryQuery) ||
      resource.host.toLowerCase().includes(libraryQuery)
    );
  });
  const unmanagedSites = sites.filter((site) => (site.siteId ?? null) === null);
  const filteredUnmanaged = unmanagedSites.filter((site) => {
    if (!libraryQuery) return true;
    return (
      site.name.toLowerCase().includes(libraryQuery) ||
      site.url.toLowerCase().includes(libraryQuery)
    );
  });
  const pendingCount = pendingLibrary.length + pendingUnmanaged.length;

  return (
    <Section
      title={`站点成员（已选 ${siteIds.size}）`}
      action={
        <Button size="sm" variant="secondary" data-testid="add-sites" onClick={openDrawer}>
          <Plus />
          添加
        </Button>
      }
    >
      <DataTableView
        table={table}
        toolbar={
          <DataTableToolbar
            table={table}
            searchPlaceholder="搜索站点成员（名称/地址）"
            searchValue={search}
            onSearchChange={setSearch}
          />
        }
        showPagination={false}
        empty={
          <StateEmpty
            compact
            description="未添加站点——点右上角「添加」从站点库或未管理站点中选择"
          />
        }
        getRowProps={(row) => ({
          "data-testid": `site-row-${row.original.id}`,
          className: cn(
            dragSiteId === row.original.id && "opacity-60 ring-1 ring-border",
            dropTargetId === row.original.id && "bg-muted/60 ring-1 ring-primary/50",
          ),
        })}
      >
        <DataTableBulkActions table={table} entityName="站点">
          <Button
            variant="destructive"
            size="sm"
            disabled={selectedIds.length === 0}
            onClick={() => setBatchRemoveOpen(true)}
          >
            <Trash2 className="size-4" />
            批量移除
          </Button>
        </DataTableBulkActions>
      </DataTableView>

      {/* 切换站点接口弹窗 */}
      <Dialog
        open={swapTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSwapTarget(null);
            setSwapChoice(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>切换接口：{swapTarget?.siteName ?? swapTarget?.name ?? ""}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">
              每个站点只能选择一个接口，选择后将替换当前接口并保留该站点的覆盖设置。
            </p>
            <ul
              role="radiogroup"
              aria-label="可选接口"
              className="flex max-h-80 flex-col gap-1 overflow-auto rounded-base border border-border p-1.5"
            >
              {swapListedCount === 0 && (
                <li>
                  <StateEmpty compact description="该站点没有已上架的接口" />
                </li>
              )}
              {swapCandidates.map((site) => {
                const listed = site.listingStatus === "listed";
                const checked = listed && swapChoice === site.id;
                return (
                  <li key={site.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      aria-label={`选择接口 ${site.name}`}
                      data-testid={`swap-option-${site.id}`}
                      disabled={!listed}
                      onClick={() => {
                        if (listed) setSwapChoice(site.id);
                      }}
                      className={cn(
                        "flex w-full items-start gap-2 rounded-base px-2 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                        listed ? "hover:bg-muted" : "cursor-not-allowed opacity-60",
                        checked && "bg-muted",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                          checked ? "border-primary" : "border-input",
                        )}
                      >
                        {checked && <span className="size-2 rounded-full bg-primary" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          {site.name}
                          {swapTarget?.id === site.id &&
                            (listed ? (
                              <Badge variant="outline" className="text-xs">
                                当前接口
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-xs">
                                当前接口 · 已下架
                              </Badge>
                            ))}
                        </span>
                        <span className="block truncate font-mono text-xs text-subtle">
                          {site.url}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setSwapTarget(null)}>
                取消
              </Button>
              <Button
                data-testid="swap-confirm"
                disabled={swapChoice === null || swapChoice === swapTarget?.id}
                onClick={confirmSwap}
              >
                确定
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* 添加站点抽屉：站点库 / 未管理站点 */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent
          side="right"
          data-testid="site-library-drawer"
          className="flex w-full flex-col gap-0 sm:max-w-lg"
        >
          <SheetHeader className="border-b border-border">
            <SheetTitle>添加站点成员</SheetTitle>
            <SheetDescription>
              从站点库选择站点（使用其默认接口），或从未管理站点中选择接口加入当前方案。
            </SheetDescription>
          </SheetHeader>
          <Tabs
            value={drawerTab}
            onValueChange={(value) => setDrawerTab(value as "library" | "unmanaged")}
            className="flex min-h-0 flex-1 flex-col gap-3 p-4"
          >
            <TabsList className="w-full">
              <TabsTrigger value="library" className="flex-1">
                站点库
              </TabsTrigger>
              <TabsTrigger value="unmanaged" className="flex-1">
                未管理站点
              </TabsTrigger>
            </TabsList>
            <Input
              aria-label="搜索站点或接口"
              placeholder="搜索名称或地址…"
              value={drawerQuery}
              onChange={(event) => setDrawerQuery(event.target.value)}
            />
            <TabsContent value="library" className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 overflow-y-auto rounded-base border border-border p-1.5">
                <ul className="flex flex-col gap-0.5">
                  {filteredLibrary.length === 0 ? (
                    <li>
                      <StateEmpty
                        compact
                        description={
                          resourceSites.length === 0 ? "站点库还没有站点" : "没有匹配的站点"
                        }
                      />
                    </li>
                  ) : (
                    filteredLibrary.map((resource) => {
                      const added = addedResourceSiteIds.has(resource.id);
                      const choice = libraryChoiceByResourceSite.get(resource.id);
                      const reason = choice?.reason;
                      const hasInterface = choice?.interfaceId !== undefined;
                      const disabled = added || reason !== undefined;
                      return (
                        <li
                          key={resource.id}
                          className={cn(
                            "flex items-center gap-2.5 rounded-base px-2 py-1.5",
                            !disabled && "hover:bg-muted",
                          )}
                        >
                          <Checkbox
                            id={`site-library-${resource.id}`}
                            data-testid={`site-library-item-${resource.id}`}
                            checked={!disabled && pendingLibrary.includes(resource.id)}
                            disabled={disabled}
                            onCheckedChange={(checked) =>
                              setPendingLibrary((prev) =>
                                checked === true
                                  ? togglePendingList(prev, resource.id)
                                  : prev.filter((id) => id !== resource.id),
                              )
                            }
                            aria-label={`选择站点 ${resource.name}`}
                          />
                          <Label
                            htmlFor={`site-library-${resource.id}`}
                            className={cn(
                              "flex min-w-0 flex-1 flex-col",
                              disabled ? "cursor-default" : "cursor-pointer",
                            )}
                          >
                            <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                              {resource.name}
                              {added && (
                                <Badge variant="outline" className="text-xs">
                                  已添加
                                </Badge>
                              )}
                              {!added && reason && (
                                <Badge
                                  variant="outline"
                                  className="text-xs"
                                  data-testid={`site-library-reason-${resource.id}`}
                                >
                                  {reason}
                                </Badge>
                              )}
                            </span>
                            <span className="truncate font-mono text-xs text-subtle">
                              {resource.host}
                              {hasInterface ? ` · ${resource.interfaceCount} 个接口` : ""}
                            </span>
                          </Label>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            </TabsContent>
            <TabsContent value="unmanaged" className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 overflow-y-auto rounded-base border border-border p-1.5">
                <ul className="flex flex-col gap-0.5">
                  {filteredUnmanaged.length === 0 ? (
                    <li>
                      <StateEmpty
                        compact
                        description={
                          unmanagedSites.length === 0 ? "没有未关联站点的接口" : "没有匹配的接口"
                        }
                      />
                    </li>
                  ) : (
                    filteredUnmanaged.map((site) => {
                      const added = siteIds.has(site.id);
                      const unlisted = site.listingStatus !== "listed";
                      const disabled = added || unlisted;
                      return (
                        <li
                          key={site.id}
                          className={cn(
                            "flex items-center gap-2.5 rounded-base px-2 py-1.5",
                            !disabled && "hover:bg-muted",
                          )}
                        >
                          <Checkbox
                            id={`unmanaged-site-${site.id}`}
                            data-testid={`unmanaged-site-item-${site.id}`}
                            checked={!disabled && pendingUnmanaged.includes(site.id)}
                            disabled={disabled}
                            onCheckedChange={(checked) =>
                              setPendingUnmanaged((prev) =>
                                checked === true
                                  ? togglePendingList(prev, site.id)
                                  : prev.filter((id) => id !== site.id),
                              )
                            }
                            aria-label={`选择接口 ${site.name}`}
                          />
                          <Label
                            htmlFor={`unmanaged-site-${site.id}`}
                            className={cn(
                              "flex min-w-0 flex-1 flex-col",
                              disabled ? "cursor-default" : "cursor-pointer",
                            )}
                          >
                            <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                              {site.name}
                              {added && (
                                <Badge variant="outline" className="text-xs">
                                  已添加
                                </Badge>
                              )}
                              {!added && unlisted && (
                                <Badge
                                  variant="outline"
                                  className="text-xs"
                                  data-testid={`unmanaged-reason-${site.id}`}
                                >
                                  未上架
                                </Badge>
                              )}
                            </span>
                            <span className="truncate font-mono text-xs text-subtle">
                              {site.url}
                            </span>
                          </Label>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            </TabsContent>
          </Tabs>
          <SheetFooter className="flex-row justify-end border-t border-border">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              取消
            </Button>
            <Button
              data-testid="site-add-confirm"
              disabled={pendingCount === 0}
              onClick={confirmDrawerAdd}
            >
              添加{pendingCount > 0 ? `（${pendingCount}）` : ""}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={batchRemoveOpen}
        onOpenChange={setBatchRemoveOpen}
        title="确认从方案移除选中的站点？"
        description={`将从当前方案中移除已选的 ${selectedIds.length} 个站点，不会删除站点库中的站点或接口。`}
        onConfirm={() => {
          removeSites(selectedIds);
          setBatchRemoveOpen(false);
        }}
      />
    </Section>
  );
}
