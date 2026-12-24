import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  sourceColumn,
  SourceField,
  sourcePatch,
  sourceToFormValue,
  StateEmpty,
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
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { CircleCheck, CircleMinus, Pencil, Plus, Trash2 } from "lucide-react";
import type { ListingStatus, LiveChannel, LiveGroup, LiveLine } from "@tvbox-hub/shared";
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
import { LiveLineEditor } from "@/components/live-line-editor";
import { isLinesTextValid, parseLiveLinesText, serializeLiveLinesText } from "@/lib/live-lines";

type ChannelRow = LiveChannel & { groupIds: number[] };

/** 线路在列表中的简短标识：优先线路名，无名时退回地址 */
function lineInlineLabel(line: LiveLine) {
  return line.name?.trim() || line.url;
}

/**
 * 直播频道：全库频道平铺列表，按名称搜索；频道可归属多个频道组。
 * 频道与播放线路在此维护，新建默认未分组；分组归属在频道组详情页维护，TXT 导入导出在「直播分组」页。
 */
function LiveChannelsPage() {
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [rows, setRows] = useState<ChannelRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [listingFilter, setListingFilter] = useState<ListingStatusFilter>("all");

  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<ChannelRow | null>(null);
  const [channelName, setChannelName] = useState("");
  const [channelLines, setChannelLines] = useState("");
  const [channelSource, setChannelSource] = useState("");
  const [channelErrors, setChannelErrors] = useState<{
    name?: string;
    lines?: string;
    form?: string;
  }>({});
  const [savingChannel, setSavingChannel] = useState(false);

  const [viewLinesChannel, setViewLinesChannel] = useState<ChannelRow | null>(null);
  const [deleteChannel, setDeleteChannel] = useState<ChannelRow | null>(null);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      const listingStatus = listingStatusQuery(listingFilter);
      if (listingStatus) params.set("listingStatus", listingStatus);
      const [groupsRes, channelsRes] = await Promise.all([
        fetch("/api/lives"),
        fetch(`/api/lives/channels?${params}`),
      ]);
      if (!groupsRes.ok) throw new Error(`HTTP ${groupsRes.status}`);
      if (!channelsRes.ok) throw new Error(`HTTP ${channelsRes.status}`);
      setGroups(((await groupsRes.json()) as { items: LiveGroup[] }).items);
      // 频道库返回全库频道（含未归属任何组的频道），每条已带 groupIds
      setRows(((await channelsRes.json()) as { items: ChannelRow[] }).items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载直播频道失败");
    } finally {
      setLoading(false);
    }
  }, [listingFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const groupNameById = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);

  const openChannelModal = useCallback((channel: ChannelRow | null) => {
    setEditingChannel(channel);
    setChannelName(channel?.name ?? "");
    setChannelLines(channel?.urls.length ? serializeLiveLinesText(channel.urls) : "");
    setChannelSource(sourceToFormValue(channel?.source));
    setChannelErrors({});
    setChannelModalOpen(true);
  }, []);

  async function handleSaveChannel(e: FormEvent) {
    e.preventDefault();
    if (savingChannel) return;
    const nextErrors: { name?: string; lines?: string } = {};
    if (!channelName.trim()) nextErrors.name = "请输入频道名称";
    if (!isLinesTextValid(channelLines)) {
      nextErrors.lines = "每条线路都需填写以 http(s):// 开头的地址，且至少一条";
    }
    setChannelErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSavingChannel(true);
    try {
      const res = await fetch(
        editingChannel ? `/api/lives/channels/${editingChannel.id}` : "/api/lives/channels",
        {
          method: editingChannel ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: channelName.trim(),
            urls: parseLiveLinesText(channelLines).lines,
            ...sourcePatch(editingChannel?.source, channelSource),
          }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setChannelErrors({ form: body.error ?? "保存失败" });
        return;
      }

      notify.success(editingChannel ? "频道已更新" : "频道已添加");
      setChannelModalOpen(false);
      setEditingChannel(null);
      await load();
    } finally {
      setSavingChannel(false);
    }
  }

  async function handleDeleteChannel(channel: ChannelRow) {
    const res = await fetch(`/api/lives/channels/${channel.id}`, { method: "DELETE" });
    if (!res.ok) return notify.error("删除失败");
    notify.success("频道已删除");
    setDeleteChannel(null);
    await load();
  }

  const columns: ColumnDef<ChannelRow>[] = [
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
      header: ({ column }) => <DataTableColumnHeader column={column} title="频道名" />,
      cell: ({ row }) => <NameCell name={row.original.name} className="font-medium" />,
      meta: { label: "频道名", className: columnWidth.name, tdClassName: "truncate" },
    },
    {
      id: "groups",
      accessorFn: (ch) => ch.groupIds.map((gid) => groupNameById.get(gid) ?? String(gid)).join(","),
      header: ({ column }) => <DataTableColumnHeader column={column} title="频道分组" />,
      cell: ({ row }) =>
        row.original.groupIds.length === 0 ? (
          <span className="text-xs text-muted-foreground">未分组</span>
        ) : (
          <span className="block truncate">
            {row.original.groupIds.map((gid) => groupNameById.get(gid) ?? String(gid)).join("、")}
          </span>
        ),
      enableSorting: false,
      meta: { label: "频道分组", tdClassName: "truncate" },
    },
    {
      id: "lines",
      accessorFn: (ch) => ch.urls.length,
      header: ({ column }) => <DataTableColumnHeader column={column} title="线路" />,
      cell: ({ row }) => {
        const lines = row.original.urls;
        if (lines.length === 0) {
          return <span className="text-xs text-muted-foreground">无线路</span>;
        }
        const firstLine = lines[0];
        return (
          <Button
            variant="ghost"
            size="sm"
            className="-ms-1 h-auto max-w-full justify-start p-0 hover:bg-transparent"
            title={lines.length > 1 ? `共 ${lines.length} 条线路，点击查看` : firstLine.url}
            aria-label={`查看 ${row.original.name} 的线路列表`}
            onClick={() => setViewLinesChannel(row.original)}
          >
            <span className="min-w-0 truncate">{lineInlineLabel(firstLine)}</span>
            {lines.length > 1 && (
              <span className="shrink-0 text-xs text-muted-foreground">等 {lines.length} 条</span>
            )}
          </Button>
        );
      },
      enableSorting: false,
      meta: { label: "线路", className: "w-72", tdClassName: "truncate" },
    },
    listingStatusColumn<ChannelRow>(),
    sourceColumn<ChannelRow>(),
    timestampsColumn<ChannelRow>(),
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => (
        <DataTableRowActions
          label={`操作 ${row.original.name}`}
          actions={[
            listingStatusRowAction(
              row.original.listingStatus,
              (status) => void handleListingStatus([row.original.id], status),
            ),
            {
              label: "编辑",
              icon: Pencil,
              onSelect: () => openChannelModal(row.original),
            },
            {
              label: "删除",
              icon: Trash2,
              destructive: true,
              onSelect: () => setDeleteChannel(row.original),
            },
          ]}
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({ data: rows, columns, getRowId: (ch) => String(ch.id) });

  const refreshAfterListingStatus = useLatestCallback(async () => {
    table.resetRowSelection();
    await load();
  });

  async function handleListingStatus(ids: number[], status: ListingStatus) {
    const endpoint = "/api/lives/channels/batch/listing-status";
    await applyListingStatus({
      endpoint,
      ids,
      status,
      entityName: "频道",
      onDone: refreshAfterListingStatus,
      onUndo: async () => {
        await applyListingStatus({
          endpoint,
          ids,
          status: status === "listed" ? "unlisted" : "listed",
          entityName: "频道",
          onDone: refreshAfterListingStatus,
        });
      },
    });
  }

  async function handleBatchDelete() {
    const ids = table.getFilteredSelectedRowModel().rows.map((row) => row.original.id);
    if (ids.length === 0) return;
    setBatchDeleting(true);
    try {
      const res = await fetch("/api/lives/channels/batch/delete", {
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
        `已删除 ${body.deleted ?? 0} 个频道` + (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      setBatchDeleteOpen(false);
      table.resetRowSelection();
      await load();
    } finally {
      setBatchDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="直播频道"
        description="频道可归属多个组；归属在频道组详情页维护，订阅组输出到直播地址。"
        actions={
          <Button onClick={() => openChannelModal(null)}>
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
            searchKey="name"
            searchPlaceholder="按频道名称搜索"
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
          rows.length === 0 ? (
            <StateEmpty description="还没有频道，点击右上角「添加」创建。" />
          ) : (
            <StateEmpty description="未找到匹配的频道" />
          )
        }
      >
        <DataTableBulkActions table={table} entityName="频道">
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
            disabled={batchDeleting}
            onClick={() => setBatchDeleteOpen(true)}
          >
            <Trash2 className="size-4" />
            批量删除
          </Button>
        </DataTableBulkActions>
      </DataTableView>

      {/* 频道弹窗 */}
      <Dialog
        open={channelModalOpen}
        onOpenChange={(open) => {
          setChannelModalOpen(open);
          if (!open) setEditingChannel(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingChannel ? "编辑频道" : "添加频道"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveChannel}>
            <FieldGroup>
              <Field data-invalid={!!channelErrors.name}>
                <FieldLabel htmlFor="channel-name">频道名称</FieldLabel>
                <Input
                  id="channel-name"
                  placeholder="如：CCTV-1"
                  maxLength={50}
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  aria-invalid={!!channelErrors.name}
                  aria-describedby={channelErrors.name ? "channel-name-error" : undefined}
                />
                {channelErrors.name && (
                  <FieldError id="channel-name-error">{channelErrors.name}</FieldError>
                )}
              </Field>
              <Field
                data-invalid={
                  !!channelErrors.lines || parseLiveLinesText(channelLines).invalid.length > 0
                }
              >
                <FieldLabel htmlFor="channel-lines">播放线路</FieldLabel>
                <LiveLineEditor
                  id="channel-lines"
                  value={channelLines}
                  error={channelErrors.lines}
                  onChange={(next) => {
                    setChannelLines(next);
                    setChannelErrors((prev) => ({ ...prev, lines: undefined, form: undefined }));
                  }}
                />
              </Field>
              <SourceField
                id="channel-source"
                value={channelSource}
                onChange={setChannelSource}
                allowUnset={editingChannel !== null}
              />
              {channelErrors.form && <FieldError>{channelErrors.form}</FieldError>}
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setChannelModalOpen(false)}
                >
                  取消
                </Button>
                <Button type="submit" disabled={savingChannel}>
                  {savingChannel && <Spinner className="py-0" />}
                  确定
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      {/* 线路列表弹窗（只读，不提供编辑） */}
      <Dialog
        open={viewLinesChannel !== null}
        onOpenChange={(open) => !open && setViewLinesChannel(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{viewLinesChannel?.name ?? ""} 的线路</DialogTitle>
          </DialogHeader>
          <ol className="flex max-h-(--list-view-max-height) flex-col gap-2 overflow-y-auto">
            {(viewLinesChannel?.urls ?? []).map((line, index) => (
              <li key={index} className="flex flex-col gap-0.5 rounded-md border px-3 py-2">
                <span className="text-sm font-medium">
                  {line.name?.trim() || `线路 ${index + 1}`}
                </span>
                <span className="font-mono text-xs break-all text-muted-foreground select-all">
                  {line.url}
                </span>
              </li>
            ))}
          </ol>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setViewLinesChannel(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteChannel !== null}
        onOpenChange={(open) => !open && setDeleteChannel(null)}
        title="删除该频道？"
        description={`删除后「${deleteChannel?.name ?? ""}」将从所属的全部频道组移除（共 ${deleteChannel?.groupIds.length ?? 0} 个），线路数据一并删除。`}
        onConfirm={() => {
          if (deleteChannel) void handleDeleteChannel(deleteChannel);
        }}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title="确认批量删除？"
        description={
          <>
            将删除已选的 {table.getFilteredSelectedRowModel().rows.length}{" "}
            个频道，其所属组的归属与线路数据一并移除。
          </>
        }
        busy={batchDeleting}
        onConfirm={() => void handleBatchDelete()}
      />
    </div>
  );
}

export default function LiveChannels() {
  return (
    <PageShell>
      <LiveChannelsPage />
    </PageShell>
  );
}
