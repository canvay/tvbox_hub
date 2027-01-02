import { PageShell } from "@/components/layout/page-shell";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  formatSource,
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
  SourceField,
  sourcePatch,
  sourceToFormValue,
  StateEmpty,
  ConfirmDialog,
  TruncatedText,
  timestampsColumn,
  type ListingStatusFilter,
} from "@/components/common";
import { useLatestCallback } from "@/components/common/listing-status";
import {
  BulkActionsBar,
  DataTableBulkActions,
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
  columnWidth,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CircleCheck,
  CircleMinus,
  Copy,
  Download,
  Eye,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { ListingStatus, LiveChannel, LiveGroup } from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { reorder } from "@/components/sortable-list";

type ChannelLite = LiveChannel & { groupIds: number[] };

/**
 * 频道分组页：维护频道组（名称/密码）、TXT 导入导出。点频道名只读查看组内频道；
 * 「查看」与「编辑」共用右侧抽屉，「查看」为只读态；
 * 编辑态可修改组信息、拖拽排序、搜索添加/批量移出频道。
 */
function ChannelGroupsPage({ initialGroupId }: { initialGroupId?: string }) {
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [listingFilter, setListingFilter] = useState<ListingStatusFilter>("all");

  /* 新建分组弹窗 */
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupPassword, setGroupPassword] = useState("");
  const [groupSource, setGroupSource] = useState(
    sourceToFormValue({ kind: "manual", ref: null, name: null }),
  );
  const [groupErrors, setGroupErrors] = useState<{ name?: string; form?: string }>({});
  const [savingGroup, setSavingGroup] = useState(false);

  /* TXT / M3U 导出 */
  const [txtModalOpen, setTxtModalOpen] = useState(false);
  const [exportText, setExportText] = useState("");
  const [exportFormat, setExportFormat] = useState<"txt" | "m3u">("txt");
  /** null 表示导出全部；非空数组表示只导出勾选分组 */
  const [exportIds, setExportIds] = useState<number[] | null>(null);

  /* 频道名只读弹窗 */
  const [channelsGroupId, setChannelsGroupId] = useState<number | null>(null);
  const channelsGroup = groups.find((g) => g.id === channelsGroupId) ?? null;

  /* 分组抽屉：查看（只读）与编辑共用 */
  const [editGroup, setEditGroup] = useState<LiveGroup | null>(null);
  const [editReadOnly, setEditReadOnly] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editSource, setEditSource] = useState("");
  const [editMemberIds, setEditMemberIds] = useState<number[]>([]);
  const [library, setLibrary] = useState<ChannelLite[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [editErrors, setEditErrors] = useState<{ name?: string; form?: string }>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [memberDrag, setMemberDrag] = useState<{ from: number; over: number | null } | null>(null);

  /* 添加频道视图：在编辑抽屉内替换展示，从频道库搜索并多选 */
  const [addChannelsOpen, setAddChannelsOpen] = useState(false);
  const [addChannelQuery, setAddChannelQuery] = useState("");
  const [pendingChannelIds, setPendingChannelIds] = useState<number[]>([]);

  /* 删除分组确认 */
  const [deleteGroup, setDeleteGroup] = useState<LiveGroup | null>(null);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      const listingStatus = listingStatusQuery(listingFilter);
      if (listingStatus) params.set("listingStatus", listingStatus);
      const res = await fetch(`/api/lives?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setGroups(((await res.json()) as { items: LiveGroup[] }).items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载频道分组失败");
    } finally {
      setLoading(false);
    }
  }, [listingFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function openGroupModal() {
    setGroupName("");
    setGroupPassword("");
    setGroupSource(sourceToFormValue({ kind: "manual", ref: null, name: null }));
    setGroupErrors({});
    setGroupModalOpen(true);
  }

  async function handleSaveGroup(e: FormEvent) {
    e.preventDefault();
    if (savingGroup) return;
    if (!groupName.trim()) {
      setGroupErrors({ name: "请输入分组名称" });
      return;
    }
    setGroupErrors({});
    setSavingGroup(true);
    try {
      const res = await fetch("/api/lives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: groupName.trim(),
          password: groupPassword.trim(),
          ...sourcePatch(null, groupSource),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setGroupErrors({ form: body.error ?? "保存失败" });
        return;
      }
      notify.success("分组已添加");
      setGroupModalOpen(false);
      await load();
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleDeleteGroup(group: LiveGroup) {
    const res = await fetch(`/api/lives/${group.id}`, { method: "DELETE" });
    if (!res.ok) return notify.error("删除失败");
    notify.success("分组已删除，频道本身已保留");
    setDeleteGroup(null);
    await load();
  }

  const loadLibrary = useCallback(async () => {
    setLibraryLoading(true);
    try {
      const res = await fetch("/api/lives/channels");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setLibrary(((await res.json()) as { items: ChannelLite[] }).items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载频道库失败");
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  const openEditDrawer = useCallback(
    (group: LiveGroup, readOnly = false) => {
      setEditGroup(group);
      setEditReadOnly(readOnly);
      setEditName(group.name);
      setEditPassword(group.password ?? "");
      setEditSource(sourceToFormValue(group.source));
      setEditMemberIds(group.channels.map((ch) => ch.id));
      setSelectedMemberIds([]);
      setMemberDrag(null);
      setAddChannelsOpen(false);
      setAddChannelQuery("");
      setPendingChannelIds([]);
      setEditErrors({});
      setLibrary([]);
      if (!readOnly) void loadLibrary();
    },
    [loadLibrary],
  );

  // 深链 `#/liveGroups/:id`：列表加载后以只读态打开对应分组抽屉
  useEffect(() => {
    if (!initialGroupId || groups.length === 0) return;
    const target = groups.find((g) => String(g.id) === initialGroupId);
    if (target) openEditDrawer(target, true);
  }, [initialGroupId, groups, openEditDrawer]);

  function closeEditDrawer() {
    setEditGroup(null);
    setEditReadOnly(false);
    setEditErrors({});
    setSelectedMemberIds([]);
    setMemberDrag(null);
    setAddChannelsOpen(false);
    setAddChannelQuery("");
    setPendingChannelIds([]);
    if (initialGroupId && window.location.hash.startsWith("#/liveGroups/")) {
      window.location.hash = "#/liveGroups";
    }
  }

  function toggleMemberSelected(channelId: number, checked: boolean) {
    setSelectedMemberIds((prev) =>
      checked
        ? prev.includes(channelId)
          ? prev
          : [...prev, channelId]
        : prev.filter((id) => id !== channelId),
    );
  }

  function removeMembers(channelIds: number[]) {
    if (channelIds.length === 0) return;
    setEditMemberIds((prev) => prev.filter((id) => !channelIds.includes(id)));
    setSelectedMemberIds((prev) => prev.filter((id) => !channelIds.includes(id)));
    setEditErrors({});
  }

  /** 指针拖动：克隆整行做绝对定位浮层跟随鼠标，松开时按 elementFromPoint 找目标行重排 */
  function startMemberDrag(event: ReactPointerEvent<HTMLSpanElement>, sourceIndex: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    const row = event.currentTarget.closest("[data-testid^='group-member-row-']");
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
    setMemberDrag({ from: sourceIndex, over: null });
    document.body.style.userSelect = "none";

    const targetAt = (x: number, y: number): number | null => {
      const targetRow = document
        .elementFromPoint(x, y)
        ?.closest("[data-testid^='group-member-row-']");
      const raw = targetRow?.getAttribute("data-member-index");
      if (raw === null || raw === undefined) return null;
      const index = Number(raw);
      return Number.isInteger(index) ? index : null;
    };

    const handleMove = (ev: PointerEvent) => {
      ghost.style.left = `${ev.clientX - offsetX}px`;
      ghost.style.top = `${ev.clientY - offsetY}px`;
      const target = targetAt(ev.clientX, ev.clientY);
      setMemberDrag((prev) =>
        prev ? { ...prev, over: target !== null && target !== sourceIndex ? target : null } : prev,
      );
    };
    const handleUp = (ev: PointerEvent) => {
      const target = targetAt(ev.clientX, ev.clientY);
      if (target !== null && target !== sourceIndex) {
        setEditMemberIds((prev) => reorder(prev, sourceIndex, target));
        setEditErrors({});
      }
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      ghost.remove();
      document.body.style.userSelect = "";
      setMemberDrag(null);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  function openAddChannels() {
    setAddChannelQuery("");
    setPendingChannelIds([]);
    setAddChannelsOpen(true);
    void loadLibrary();
  }

  function closeAddChannels() {
    setAddChannelsOpen(false);
    setAddChannelQuery("");
    setPendingChannelIds([]);
  }

  function confirmAddChannels() {
    if (pendingChannelIds.length === 0) return;
    setEditMemberIds((prev) => [...prev, ...pendingChannelIds.filter((id) => !prev.includes(id))]);
    setEditErrors({});
    closeAddChannels();
  }

  async function handleSaveEdit() {
    if (!editGroup || savingEdit) return;
    const name = editName.trim();
    if (!name) {
      setEditErrors({ name: "请输入分组名称" });
      return;
    }
    setSavingEdit(true);
    setEditErrors({});
    try {
      const password = editPassword.trim();
      const sourcePatchBody = sourcePatch(editGroup.source, editSource);
      const infoChanged =
        name !== editGroup.name ||
        password !== (editGroup.password ?? "") ||
        "source" in sourcePatchBody;
      if (infoChanged) {
        const res = await fetch(`/api/lives/${editGroup.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, password, ...sourcePatchBody }),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setEditErrors({ form: body.error ?? "保存分组信息失败" });
          return;
        }
      }

      const originalIds = new Set(editGroup.channels.map((ch) => ch.id));
      const addedIds = editMemberIds.filter((id) => !originalIds.has(id));
      const removedIds = editGroup.channels
        .filter((ch) => !editMemberIds.includes(ch.id))
        .map((ch) => ch.id);
      const changedIds = [...addedIds, ...removedIds];
      let done = 0;
      for (const channelId of changedIds) {
        const ch = library.find((item) => item.id === channelId);
        if (!ch) {
          setEditErrors({ form: "频道库数据已变化，请重新打开编辑" });
          return;
        }
        const nextGroupIds = addedIds.includes(ch.id)
          ? [...new Set([...ch.groupIds, editGroup.id])]
          : ch.groupIds.filter((gid) => gid !== editGroup.id);
        const res = await fetch(`/api/lives/channels/${ch.id}/groups`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groupIds: nextGroupIds }),
        });
        if (!res.ok) {
          if (done > 0) await load();
          setEditErrors({ form: `更新频道「${ch.name}」的归属失败，请重试` });
          return;
        }
        done++;
      }

      const keptOriginalIds = editGroup.channels
        .map((ch) => ch.id)
        .filter((id) => editMemberIds.includes(id));
      const expectedOrder = [...keptOriginalIds, ...addedIds];
      const orderChanged =
        editMemberIds.length > 0 &&
        (editMemberIds.length !== expectedOrder.length ||
          editMemberIds.some((id, index) => id !== expectedOrder[index]));
      if (orderChanged) {
        const res = await fetch(`/api/lives/${editGroup.id}/channels/order`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channelIds: editMemberIds }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          if (infoChanged || done > 0) await load();
          setEditErrors({ form: body.error ?? "保存频道顺序失败" });
          return;
        }
      }

      const parts: string[] = [];
      if (infoChanged) parts.push("组信息已更新");
      if (addedIds.length > 0) parts.push(`已加入 ${addedIds.length} 个频道`);
      if (removedIds.length > 0) parts.push(`已移出 ${removedIds.length} 个频道`);
      if (orderChanged) parts.push("频道顺序已更新");
      notify.success(parts.length > 0 ? parts.join("，") : "未做任何修改");
      closeEditDrawer();
      await load();
    } finally {
      setSavingEdit(false);
    }
  }

  async function loadExportText(ids: number[] | null, format: "txt" | "m3u") {
    const params = new URLSearchParams({ format });
    if (ids?.length) params.set("ids", ids.join(","));
    const res = await fetch(`/api/lives/export?${params}`);
    if (!res.ok) return notify.error("导出失败");
    setExportText(await res.text());
  }

  function openExport(ids: number[] | null = null) {
    setExportIds(ids);
    void loadExportText(ids, exportFormat);
    setTxtModalOpen(true);
  }

  function handleExportFormatChange(value: "txt" | "m3u") {
    setExportFormat(value);
    void loadExportText(exportIds, value);
  }

  function selectedIds(): number[] {
    return table.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
  }

  const refreshAfterListingStatus = useLatestCallback(async () => {
    table.resetRowSelection();
    await load();
  });

  async function handleListingStatus(ids: number[], status: ListingStatus) {
    const endpoint = "/api/lives/batch/listing-status";
    await applyListingStatus({
      endpoint,
      ids,
      status,
      entityName: "分组",
      onDone: refreshAfterListingStatus,
      onUndo: async () => {
        await applyListingStatus({
          endpoint,
          ids,
          status: status === "listed" ? "unlisted" : "listed",
          entityName: "分组",
          onDone: refreshAfterListingStatus,
        });
      },
    });
  }

  async function handleBatchDelete() {
    const ids = selectedIds();
    if (ids.length === 0) return;
    setBatchDeleting(true);
    try {
      const res = await fetch("/api/lives/batch/delete", {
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
        `已删除 ${body.deleted ?? 0} 个分组` + (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      setBatchDeleteOpen(false);
      table.resetRowSelection();
      await load();
    } finally {
      setBatchDeleting(false);
    }
  }

  const columns: ColumnDef<LiveGroup>[] = [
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
      id: "channels",
      accessorFn: (g) => g.channels.map((ch) => ch.name).join("、"),
      header: "频道",
      cell: ({ row }) => {
        const names = row.original.channels.map((ch) => ch.name);
        if (names.length === 0) {
          return <span className="text-muted-foreground">-</span>;
        }
        const fullText = names.join("、");
        return (
          <Button
            variant="link"
            size="sm"
            className="h-auto min-w-0 max-w-full shrink justify-start p-0 font-normal"
            aria-label={`查看 ${row.original.name} 的频道`}
            onClick={() => setChannelsGroupId(row.original.id)}
          >
            <TruncatedText text={fullText} />
          </Button>
        );
      },
      enableSorting: false,
      meta: { label: "频道", className: columnWidth.channels, tdClassName: "truncate" },
    },
    {
      accessorKey: "password",
      header: "密码",
      cell: ({ row }) =>
        row.original.password ? (
          <Badge variant="warning">有密码</Badge>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
      enableSorting: false,
      meta: { label: "密码", className: columnWidth.short },
    },
    listingStatusColumn<LiveGroup>(),
    sourceColumn<LiveGroup>(),
    timestampsColumn<LiveGroup>(),
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => {
        const g = row.original;
        return (
          <DataTableRowActions
            label={`操作 ${g.name}`}
            actions={[
              {
                label: "查看",
                icon: Eye,
                onSelect: () => openEditDrawer(g, true),
              },
              {
                label: "编辑",
                icon: Pencil,
                onSelect: () => openEditDrawer(g),
              },
              listingStatusRowAction(
                g.listingStatus,
                (status) => void handleListingStatus([g.id], status),
              ),
              {
                label: "删除",
                icon: Trash2,
                destructive: true,
                onSelect: () => setDeleteGroup(g),
              },
            ]}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({ data: groups, columns, getRowId: (g) => String(g.id) });

  const editMemberChannels = editMemberIds.flatMap((id) => {
    const ch =
      library.find((item) => item.id === id) ?? editGroup?.channels.find((item) => item.id === id);
    return ch ? [ch] : [];
  });
  const addChannelSearch = addChannelQuery.trim().toLowerCase();
  const filteredLibrary = library.filter(
    (ch) => !addChannelSearch || ch.name.toLowerCase().includes(addChannelSearch),
  );

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="频道分组"
        description="对应 TXT「组名,#genre#」行，可设密码；点击频道名查看组内频道，编辑分组可搜索添加或移出频道。"
        actions={
          <>
            <Button onClick={() => openGroupModal()}>
              <Plus />
              添加
            </Button>
          </>
        }
      />
      <DataTableView
        table={table}
        loading={loading}
        toolbar={
          <DataTableToolbar
            table={table}
            searchKey="name"
            searchPlaceholder="按分组名称搜索"
            filters={[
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
        empty={
          groups.length === 0 ? (
            <StateEmpty description="还没有频道分组" />
          ) : (
            <StateEmpty description="未找到匹配的频道分组" />
          )
        }
      >
        <DataTableBulkActions table={table} entityName="分组">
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
          <Button variant="secondary" size="sm" onClick={() => openExport(selectedIds())}>
            <Download className="size-4" />
            导出所选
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

      {/* 新建分组弹窗 */}
      <Dialog open={groupModalOpen} onOpenChange={setGroupModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>添加分组</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveGroup}>
            <FieldGroup>
              <Field data-invalid={!!groupErrors.name}>
                <FieldLabel htmlFor="group-name">分组名称</FieldLabel>
                <Input
                  id="group-name"
                  placeholder="如：央视频道"
                  maxLength={50}
                  value={groupName}
                  onChange={(e) => {
                    setGroupName(e.target.value);
                    if (groupErrors.name) {
                      setGroupErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                  aria-invalid={!!groupErrors.name}
                  aria-describedby={groupErrors.name ? "group-name-error" : undefined}
                />
                {groupErrors.name && (
                  <FieldError id="group-name-error">{groupErrors.name}</FieldError>
                )}
              </Field>
              <SourceField id="group-source" value={groupSource} onChange={setGroupSource} />
              <Field>
                <FieldLabel htmlFor="group-password">分组密码（可选）</FieldLabel>
                <Input
                  id="group-password"
                  placeholder="填写后该分组需密码，TXT 中写作「组名_密码」"
                  value={groupPassword}
                  onChange={(e) => setGroupPassword(e.target.value)}
                />
              </Field>
              {groupErrors.form && <FieldError>{groupErrors.form}</FieldError>}
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setGroupModalOpen(false)}>
                  取消
                </Button>
                <Button type="submit" disabled={savingGroup}>
                  {savingGroup && <Spinner className="py-0" />}
                  确定
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      {/* TXT / M3U 导出 */}
      <Dialog open={txtModalOpen} onOpenChange={setTxtModalOpen}>
        <DialogContent className="w-(--dialog-width-wide)">
          <DialogHeader>
            <DialogTitle>导出直播源</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <Select
                value={exportFormat}
                onValueChange={(value) => handleExportFormatChange(value as "txt" | "m3u")}
              >
                <SelectTrigger className="h-8 w-28" aria-label="导出格式">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="txt">TXT</SelectItem>
                  <SelectItem value="m3u">M3U</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  const copied = await copyText(exportText);
                  if (copied) notify.success("已复制全部内容");
                  else notify.error("复制失败，请手动复制导出内容");
                }}
              >
                <Copy />
                复制
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              仅含已选的 {exportIds?.length ?? 0} 个分组
            </p>
            <CodeBlock>
              <CodeBlockContent wrap className="max-h-96">
                {exportText}
              </CodeBlockContent>
            </CodeBlock>
          </div>
        </DialogContent>
      </Dialog>

      {/* 编辑分组抽屉：组信息 + 频道搜索添加 / 移出 */}
      <Sheet
        open={editGroup !== null}
        onOpenChange={(open) => {
          if (!open) closeEditDrawer();
        }}
      >
        <SheetContent
          side="right"
          data-testid="group-edit-drawer"
          data-mode={editReadOnly ? "view" : "edit"}
          className="flex w-full flex-col gap-0 overflow-hidden sm:max-w-lg"
        >
          <div
            key={addChannelsOpen ? "add" : editReadOnly ? "view" : "edit"}
            className={cn(
              "flex min-h-0 flex-1 flex-col animate-in fade-in-25 duration-300 ease-out",
              addChannelsOpen ? "slide-in-from-end-24" : "slide-in-from-start-24",
            )}
          >
            {addChannelsOpen ? (
              <>
                <SheetHeader className="border-b border-border">
                  <SheetTitle>添加频道</SheetTitle>
                  <SheetDescription>
                    搜索并多选要加入「{editGroup?.name ?? ""}」的频道。
                  </SheetDescription>
                </SheetHeader>
                <div
                  data-testid="channel-add-view"
                  className="flex min-h-0 flex-1 flex-col gap-3 p-4"
                >
                  <Input
                    aria-label="搜索频道库"
                    placeholder="按频道名称搜索…"
                    value={addChannelQuery}
                    onChange={(e) => setAddChannelQuery(e.target.value)}
                  />
                  <div className="min-h-0 flex-1 overflow-y-auto rounded-base border border-border p-1.5">
                    <ul className="flex flex-col gap-0.5">
                      {libraryLoading ? (
                        <li className="py-6 text-center text-sm text-muted-foreground">
                          加载频道库…
                        </li>
                      ) : filteredLibrary.length === 0 ? (
                        <li>
                          <StateEmpty
                            compact
                            description={
                              library.length === 0 ? "频道库还没有频道" : "没有匹配的频道"
                            }
                          />
                        </li>
                      ) : (
                        filteredLibrary.map((ch) => {
                          const added = editMemberIds.includes(ch.id);
                          const checked = !added && pendingChannelIds.includes(ch.id);
                          return (
                            <li
                              key={ch.id}
                              className={cn(
                                "flex items-center gap-2.5 rounded-base px-2 py-1.5",
                                !added && "hover:bg-muted",
                              )}
                            >
                              <Checkbox
                                id={`channel-add-option-${ch.id}`}
                                data-testid={`channel-add-option-${ch.id}`}
                                checked={checked}
                                disabled={added}
                                onCheckedChange={(value) =>
                                  setPendingChannelIds((prev) =>
                                    value === true
                                      ? prev.includes(ch.id)
                                        ? prev
                                        : [...prev, ch.id]
                                      : prev.filter((id) => id !== ch.id),
                                  )
                                }
                                aria-label={`选择频道 ${ch.name}`}
                              />
                              <Label
                                htmlFor={`channel-add-option-${ch.id}`}
                                className={cn(
                                  "flex min-w-0 flex-1 flex-col",
                                  added ? "cursor-default" : "cursor-pointer",
                                )}
                              >
                                <span className="flex items-center gap-2 text-sm font-medium">
                                  {ch.name}
                                  {added && (
                                    <Badge variant="outline" className="text-xs">
                                      已添加
                                    </Badge>
                                  )}
                                </span>
                                <span className="text-xs text-subtle">{ch.urls.length} 路</span>
                              </Label>
                            </li>
                          );
                        })
                      )}
                    </ul>
                  </div>
                </div>
                <SheetFooter className="flex-row justify-end border-t border-border">
                  <Button variant="secondary" onClick={closeAddChannels}>
                    取消
                  </Button>
                  <Button
                    data-testid="channel-add-confirm"
                    disabled={pendingChannelIds.length === 0}
                    onClick={confirmAddChannels}
                  >
                    添加{pendingChannelIds.length > 0 ? `（${pendingChannelIds.length}）` : ""}
                  </Button>
                </SheetFooter>
              </>
            ) : (
              <>
                <SheetHeader className="border-b border-border">
                  <SheetTitle>{editReadOnly ? "查看分组" : "编辑分组"}</SheetTitle>
                  <SheetDescription>
                    {editReadOnly
                      ? "只读查看分组信息与组内频道。"
                      : "修改组名/密码，或添加、移出频道；频道列表可拖拽排序。"}
                  </SheetDescription>
                </SheetHeader>
                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
                  {editReadOnly ? (
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-base border border-border px-3 py-2 text-sm">
                      <span className="text-muted-foreground">
                        名称：<span className="font-medium text-foreground">{editName}</span>
                      </span>
                      <span className="text-muted-foreground">
                        密码：
                        {editPassword ? <Badge variant="warning">有密码</Badge> : <span>无</span>}
                      </span>
                      <span className="text-muted-foreground">
                        来源：
                        <span className="text-foreground">{formatSource(editGroup?.source)}</span>
                      </span>
                    </div>
                  ) : (
                    <FieldGroup>
                      <Field data-invalid={!!editErrors.name}>
                        <FieldLabel htmlFor="edit-group-name">分组名称</FieldLabel>
                        <Input
                          id="edit-group-name"
                          maxLength={50}
                          value={editName}
                          onChange={(e) => {
                            setEditName(e.target.value);
                            if (editErrors.name) {
                              setEditErrors((prev) => ({ ...prev, name: undefined }));
                            }
                          }}
                          aria-invalid={!!editErrors.name}
                          aria-describedby={editErrors.name ? "edit-group-name-error" : undefined}
                        />
                        {editErrors.name && (
                          <FieldError id="edit-group-name-error">{editErrors.name}</FieldError>
                        )}
                      </Field>
                      <SourceField
                        id="edit-group-source"
                        value={editSource}
                        onChange={(value) => {
                          setEditSource(value);
                          if (editErrors.form) {
                            setEditErrors((prev) => ({ ...prev, form: undefined }));
                          }
                        }}
                        allowUnset
                      />
                      <Field>
                        <FieldLabel htmlFor="edit-group-password">
                          分组密码（可选，留空则取消密码）
                        </FieldLabel>
                        <Input
                          id="edit-group-password"
                          value={editPassword}
                          onChange={(e) => {
                            setEditPassword(e.target.value);
                            if (editErrors.form) {
                              setEditErrors((prev) => ({ ...prev, form: undefined }));
                            }
                          }}
                        />
                      </Field>
                    </FieldGroup>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">
                        组内频道{" "}
                        <span className="font-normal tabular-nums text-muted-foreground">
                          {editMemberChannels.length} 个
                        </span>
                      </h3>
                      {!editReadOnly && (
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid="open-add-channels"
                          onClick={openAddChannels}
                        >
                          <Plus />
                          添加频道
                        </Button>
                      )}
                    </div>
                    {editMemberChannels.length === 0 ? (
                      <StateEmpty
                        compact
                        description={
                          editReadOnly
                            ? "该组还没有频道。"
                            : "该组还没有频道，可点击「添加频道」搜索加入。"
                        }
                      />
                    ) : (
                      <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-base border border-border">
                        {editMemberChannels.map((ch, index) => (
                          <li
                            key={ch.id}
                            data-testid={`group-member-row-${ch.id}`}
                            data-member-index={index}
                            className={cn(
                              "flex items-center gap-2 px-3 py-2 text-sm",
                              memberDrag?.from === index && "opacity-60",
                              memberDrag?.over === index &&
                                memberDrag.from !== index &&
                                "bg-accent",
                            )}
                          >
                            {!editReadOnly && (
                              <span
                                title="拖动调整顺序"
                                aria-label={`拖动排序 ${ch.name}`}
                                onPointerDown={(event) => startMemberDrag(event, index)}
                                className="inline-flex shrink-0 cursor-grab items-center justify-center text-subtle active:cursor-grabbing"
                              >
                                <GripVertical className="size-4" />
                              </span>
                            )}
                            {!editReadOnly && (
                              <Checkbox
                                checked={selectedMemberIds.includes(ch.id)}
                                onCheckedChange={(value) =>
                                  toggleMemberSelected(ch.id, value === true)
                                }
                                aria-label={`选择频道 ${ch.name}`}
                                data-testid={`member-checkbox-${ch.id}`}
                              />
                            )}
                            <span className="min-w-0 flex-1 truncate font-medium">{ch.name}</span>
                            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                              {ch.urls.length} 路
                            </span>
                            {!editReadOnly && (
                              <Button
                                variant="link-danger"
                                size="icon-sm"
                                className="shrink-0"
                                aria-label={`移出本组 ${ch.name}`}
                                title="移出本组"
                                onClick={() => removeMembers([ch.id])}
                              >
                                <Trash2 />
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {editErrors.form && <FieldError>{editErrors.form}</FieldError>}
                </div>
                <SheetFooter className="flex-row justify-end border-t border-border">
                  {editReadOnly ? (
                    <Button variant="secondary" onClick={closeEditDrawer}>
                      关闭
                    </Button>
                  ) : (
                    <>
                      <Button variant="secondary" onClick={closeEditDrawer}>
                        取消
                      </Button>
                      <Button
                        data-testid="save-group-edit"
                        disabled={savingEdit}
                        onClick={() => void handleSaveEdit()}
                      >
                        {savingEdit && <Spinner className="py-0" />}
                        保存
                      </Button>
                    </>
                  )}
                </SheetFooter>
              </>
            )}
          </div>
          <BulkActionsBar
            position="absolute"
            selectedCount={editReadOnly || addChannelsOpen ? 0 : selectedMemberIds.length}
            entityName="频道"
            onClearSelection={() => setSelectedMemberIds([])}
          >
            <Button
              variant="destructive"
              size="sm"
              data-testid="batch-remove-channels"
              onClick={() => removeMembers(selectedMemberIds)}
            >
              <Trash2 className="size-4" />
              批量删除
            </Button>
          </BulkActionsBar>
        </SheetContent>
      </Sheet>

      {/* 频道名：只读清单 */}
      <Dialog
        open={channelsGroup !== null}
        onOpenChange={(open) => !open && setChannelsGroupId(null)}
      >
        <DialogContent className="w-(--dialog-width-wider)">
          <DialogHeader>
            <DialogTitle>
              {channelsGroup?.name} 的频道
              <span className="ml-2 text-sm font-normal tabular-nums text-muted-foreground">
                {channelsGroup?.channels.length ?? 0} 个
              </span>
            </DialogTitle>
          </DialogHeader>
          {channelsGroup?.channels.length === 0 ? (
            <StateEmpty description="该组还没有频道。" />
          ) : (
            <div className="flex max-h-96 flex-col divide-y divide-border overflow-y-auto rounded-base border border-border">
              {channelsGroup?.channels.map((ch) => (
                <div key={ch.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">{ch.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {ch.urls.length} 路
                  </span>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除分组 */}
      <ConfirmDialog
        open={deleteGroup !== null}
        onOpenChange={(open) => !open && setDeleteGroup(null)}
        title="删除分组？"
        description={`删除「${deleteGroup?.name ?? ""}」只会解除频道与该组的归属，频道本身与其他组的归属均保留。`}
        onConfirm={() => {
          if (deleteGroup) void handleDeleteGroup(deleteGroup);
        }}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title="确认批量删除？"
        description={
          <>
            将删除已选的 {table.getFilteredSelectedRowModel().rows.length}{" "}
            个分组，频道本身与其他组的归属均保留。
          </>
        }
        busy={batchDeleting}
        onConfirm={() => void handleBatchDelete()}
      />
    </div>
  );
}

export default function ChannelGroups(props: { initialGroupId?: string }) {
  return (
    <PageShell>
      <ChannelGroupsPage {...props} />
    </PageShell>
  );
}
