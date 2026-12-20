import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { notify, PageHeader, StateEmpty, ConfirmDialog } from "@/components/common";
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
import { Copy, Download, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import type { LiveGroup } from "@tvbox-hub/shared";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * 频道分组页：维护频道组（名称/密码）、TXT 导入导出。点频道数只读查看组内频道；
 * 组内频道的增删与组的编辑在频道组详情页完成。
 */
function ChannelGroupsPage() {
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [loading, setLoading] = useState(false);

  /* 新建分组弹窗（编辑在详情页） */
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupPassword, setGroupPassword] = useState("");
  const [groupError, setGroupError] = useState<string | null>(null);

  /* TXT / M3U 导出 */
  const [txtModalOpen, setTxtModalOpen] = useState(false);
  const [exportText, setExportText] = useState("");
  const [exportFormat, setExportFormat] = useState<"txt" | "m3u">("txt");
  /** null 表示导出全部；非空数组表示只导出勾选分组 */
  const [exportIds, setExportIds] = useState<number[] | null>(null);

  /* 频道数只读弹窗 */
  const [channelsGroupId, setChannelsGroupId] = useState<number | null>(null);
  const channelsGroup = groups.find((g) => g.id === channelsGroupId) ?? null;

  /* 删除分组确认 */
  const [deleteGroup, setDeleteGroup] = useState<LiveGroup | null>(null);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/lives");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setGroups(((await res.json()) as { items: LiveGroup[] }).items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载频道分组失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openGroupModal() {
    setGroupName("");
    setGroupPassword("");
    setGroupError(null);
    setGroupModalOpen(true);
  }

  async function handleSaveGroup(e: FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) return setGroupError("请输入分组名称");
    const res = await fetch("/api/lives", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: groupName.trim(), password: groupPassword.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return setGroupError(body.error ?? "保存失败");
    notify.success("分组已添加");
    setGroupModalOpen(false);
    await load();
  }

  async function handleDeleteGroup(group: LiveGroup) {
    const res = await fetch(`/api/lives/${group.id}`, { method: "DELETE" });
    if (!res.ok) return notify.error("删除失败");
    notify.success("分组已删除，频道本身已保留");
    setDeleteGroup(null);
    await load();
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
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      meta: { label: "名称", tdClassName: "truncate" },
    },
    {
      accessorKey: "password",
      header: ({ column }) => <DataTableColumnHeader column={column} title="密码" />,
      cell: ({ row }) =>
        row.original.password ? (
          <Badge variant="warning">有密码</Badge>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
      meta: { label: "密码", className: columnWidth.short },
    },
    {
      id: "channels",
      accessorFn: (g) => g.channels.length,
      header: ({ column }) => <DataTableColumnHeader column={column} title="频道数" />,
      cell: ({ row }) => (
        <Button
          variant="link"
          size="sm"
          aria-label={`查看 ${row.original.name} 的频道`}
          onClick={() => setChannelsGroupId(row.original.id)}
        >
          {row.original.channels.length}
        </Button>
      ),
      meta: { label: "频道数", className: columnWidth.count, tdClassName: "tabular-nums" },
    },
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
                label: "查看详情",
                icon: Eye,
                onSelect: () => {
                  window.location.hash = `#/liveGroups/${g.id}`;
                },
              },
              {
                label: "编辑",
                icon: Pencil,
                onSelect: () => {
                  window.location.hash = `#/liveGroups/${g.id}/edit`;
                },
              },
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

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="频道分组"
        description="对应 TXT「组名,#genre#」行，可设密码；点「频道数」看组内频道，查看/编辑进详情页。"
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
          <DataTableToolbar table={table} searchKey="name" searchPlaceholder="按分组名称搜索" />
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
          <form onSubmit={handleSaveGroup} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="group-name">分组名称</Label>
              <Input
                id="group-name"
                placeholder="如：央视频道"
                maxLength={50}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
              />
              <Label htmlFor="group-password">分组密码（可选）</Label>
              <Input
                id="group-password"
                placeholder="填写后该分组需密码，TXT 中写作「组名_密码」"
                value={groupPassword}
                onChange={(e) => setGroupPassword(e.target.value)}
              />
              {groupError && <p className="text-xs text-danger">{groupError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setGroupModalOpen(false)}>
                取消
              </Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* TXT / M3U 导出 */}
      <Dialog open={txtModalOpen} onOpenChange={setTxtModalOpen}>
        <DialogContent className="w-[min(92vw,40rem)]">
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
                onClick={() => {
                  void navigator.clipboard.writeText(exportText);
                  notify.success("已复制全部内容");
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

      {/* 频道数：只读清单 */}
      <Dialog
        open={channelsGroup !== null}
        onOpenChange={(open) => !open && setChannelsGroupId(null)}
      >
        <DialogContent className="w-[min(92vw,44rem)]">
          <DialogHeader>
            <DialogTitle>
              {channelsGroup?.name} 的频道
              <span className="ml-2 text-sm font-normal tabular-nums text-muted-foreground">
                {channelsGroup?.channels.length ?? 0} 个
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
            {channelsGroup?.channels.length === 0 && <StateEmpty description="该组还没有频道。" />}
            {channelsGroup?.channels.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center gap-2 rounded-base border border-border bg-muted px-3 py-2 text-sm"
              >
                <span className="min-w-0 flex-1 truncate font-medium">{ch.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {ch.urls.length} 路
                </span>
              </div>
            ))}
          </div>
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

export default function ChannelGroups() {
  return (
    <PageShell>
      <ChannelGroupsPage />
    </PageShell>
  );
}
