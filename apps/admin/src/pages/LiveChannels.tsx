import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Info, Plus } from "lucide-react";
import type { LiveChannel, LiveGroup, LiveLine } from "@tvbox-hub/shared";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Spinner } from "@/components/ui/spinner";
import { LiveLineEditor, isLinesValid } from "@/components/live-line-editor";

type ChannelRow = LiveChannel & { groupIds: number[] };

/**
 * 直播频道：全库频道平铺列表，可按频道分组筛选；频道可归属多个频道组。
 * 频道与播放线路的维护在此完成；分组维护与 TXT 导入导出在「频道分组」页。
 */
export default function LiveChannels() {
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterGroupId, setFilterGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");

  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<ChannelRow | null>(null);
  const [channelName, setChannelName] = useState("");
  const [channelLines, setChannelLines] = useState<LiveLine[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);
  const [groupQuery, setGroupQuery] = useState("");
  const [channelError, setChannelError] = useState<string | null>(null);

  const [deleteChannel, setDeleteChannel] = useState<ChannelRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/lives");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: LiveGroup[] };
      setGroups(body.items);
      setFilterGroupId((prev) =>
        prev !== null && body.items.some((g) => g.id === prev) ? prev : null,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载直播频道失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 同一频道会出现在多个组的 channels 里，按 id 去重并汇总 groupIds
  const rows = useMemo<ChannelRow[]>(() => {
    const map = new Map<number, ChannelRow>();
    for (const g of groups) {
      for (const ch of g.channels) {
        const existing = map.get(ch.id);
        if (existing) existing.groupIds.push(g.id);
        else map.set(ch.id, { ...ch, groupIds: [g.id] });
      }
    }
    return [...map.values()];
  }, [groups]);

  const groupNameById = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);
  const visibleRows = rows.filter(
    (ch) =>
      (filterGroupId === null || ch.groupIds.includes(filterGroupId)) &&
      ch.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  function openChannelModal(channel: ChannelRow | null) {
    setEditingChannel(channel);
    setChannelName(channel?.name ?? "");
    setChannelLines(channel?.urls.length ? channel.urls : [{ url: "" }]);
    setSelectedGroupIds(channel ? [...channel.groupIds] : (groups[0] ? [groups[0].id] : []));
    setGroupQuery("");
    setChannelError(null);
    setChannelModalOpen(true);
  }

  async function handleSaveChannel(e: FormEvent) {
    e.preventDefault();
    if (!channelName.trim()) return setChannelError("请输入频道名称");
    if (!isLinesValid(channelLines)) {
      return setChannelError("每条线路都需填写以 http(s):// 开头的地址，且至少一条");
    }
    if (selectedGroupIds.length === 0) {
      return setChannelError("请至少选择一个所属频道分组");
    }

    // 先保存基本信息（新建时挂到第一个组），再整体替换归属
    const baseUrl = editingChannel
      ? `/api/lives/channels/${editingChannel.id}`
      : `/api/lives/${selectedGroupIds[0]}/channels`;
    const res = await fetch(baseUrl, {
      method: editingChannel ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: channelName.trim(), urls: channelLines }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; id?: number };
    if (!res.ok) return setChannelError(body.error ?? "保存失败");

    const channelId = editingChannel ? editingChannel.id : body.id!;
    const grpRes = await fetch(`/api/lives/channels/${channelId}/groups`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupIds: selectedGroupIds }),
    });
    if (!grpRes.ok) {
      const gbody = (await grpRes.json().catch(() => ({}))) as { error?: string };
      return setChannelError(gbody.error ?? "保存分组归属失败");
    }

    toast.success(editingChannel ? "频道已更新" : "频道已添加");
    setChannelModalOpen(false);
    setEditingChannel(null);
    await load();
  }

  async function handleDeleteChannel(channel: ChannelRow) {
    const res = await fetch(`/api/lives/channels/${channel.id}`, { method: "DELETE" });
    if (!res.ok) return toast.error("删除失败");
    toast.success("频道已删除");
    setDeleteChannel(null);
    await load();
  }

  const filteredGroupOptions = groups.filter((g) =>
    g.name.toLowerCase().includes(groupQuery.trim().toLowerCase()),
  );

  if (loading) return <Spinner />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>直播频道</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => openChannelModal(null)} disabled={groups.length === 0}>
            <Plus />
            添加频道
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <Alert variant="info" className="mb-4">
          <Info />
          <AlertDescription>
            一个频道可归属多个频道组；加入订阅的组会输出到直播地址。未归属任何组的频道仅在列表中保留。
          </AlertDescription>
        </Alert>
        {groups.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Input
              placeholder="按频道名称搜索"
              className="w-56"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              value={filterGroupId === null ? "all" : String(filterGroupId)}
              onValueChange={(value) => setFilterGroupId(value === "all" ? null : Number(value))}
            >
              <SelectTrigger className="w-40" aria-label="分组筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部分组</SelectItem>
                {groups.map((g) => (
                  <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">共 {visibleRows.length} 个频道</span>
          </div>
        )}
        {groups.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            还没有频道分组，请先在「频道分组」页创建。
          </p>
        ) : visibleRows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">未找到匹配的频道</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>频道名称</TableHead>
                <TableHead>所属频道分组</TableHead>
                <TableHead>线路</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleRows.map((ch) => (
                <TableRow key={ch.id}>
                  <TableCell className="font-medium">{ch.name}</TableCell>
                  <TableCell>
                    {ch.groupIds.length === 0 ? (
                      <span className="text-xs text-muted-foreground">未分组</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {ch.groupIds.map((gid) => (
                          <Badge key={gid}>{groupNameById.get(gid) ?? gid}</Badge>
                        ))}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <Button variant="link" size="sm" aria-label={`编辑 ${ch.name} 的线路`} onClick={() => openChannelModal(ch)}>
                      {ch.urls.length}
                    </Button>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      <Button variant="link" size="sm" onClick={() => openChannelModal(ch)}>编辑</Button>
                      <Button variant="link-danger" size="sm" onClick={() => setDeleteChannel(ch)}>删除</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* 频道弹窗 */}
      <Dialog open={channelModalOpen} onOpenChange={(open) => { setChannelModalOpen(open); if (!open) setEditingChannel(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingChannel ? "编辑频道" : "添加频道"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveChannel} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="channel-name">频道名称</Label>
              <Input
                id="channel-name"
                placeholder="如：CCTV-1"
                maxLength={50}
                value={channelName}
                onChange={(e) => setChannelName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>所属频道分组（可多选）</Label>
              <Input
                aria-label="搜索频道分组"
                placeholder="搜索分组…"
                value={groupQuery}
                onChange={(e) => setGroupQuery(e.target.value)}
              />
              <ul className="flex max-h-40 flex-col gap-0.5 overflow-auto rounded-base border border-border p-1.5">
                {filteredGroupOptions.length === 0 ? (
                  <li className="py-3 text-center text-xs text-muted-foreground">没有匹配的分组</li>
                ) : (
                  filteredGroupOptions.map((g) => (
                    <li key={g.id} className="flex items-center gap-2.5 rounded-base px-2 py-1 hover:bg-muted">
                      <Checkbox
                        id={`ch-group-${g.id}`}
                        checked={selectedGroupIds.includes(g.id)}
                        onCheckedChange={(checked) =>
                          setSelectedGroupIds((prev) =>
                            checked ? [...prev, g.id] : prev.filter((id) => id !== g.id),
                          )
                        }
                        aria-label={`选择分组 ${g.name}`}
                      />
                      <Label htmlFor={`ch-group-${g.id}`} className="cursor-pointer text-sm">{g.name}</Label>
                    </li>
                  ))
                )}
              </ul>
              <p className="text-xs text-muted-foreground">已选 {selectedGroupIds.length} 个分组；频道名全局唯一。</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>播放线路（拖拽排序，可增删）</Label>
              <LiveLineEditor lines={channelLines} onChange={setChannelLines} />
              {channelError && <p className="text-xs text-danger">{channelError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setChannelModalOpen(false)}>取消</Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteChannel !== null} onOpenChange={(open) => !open && setDeleteChannel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该频道？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后「{deleteChannel?.name ?? ""}」将从所属的全部频道组移除（共 {deleteChannel?.groupIds.length ?? 0} 个），线路数据一并删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteChannel(deleteChannel!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
