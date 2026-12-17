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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Spinner } from "@/components/ui/spinner";
import { LiveLineEditor, isLinesValid } from "@/components/live-line-editor";

type ChannelRow = LiveChannel & { groupIds: number[] };

/**
 * 直播频道：全库频道平铺列表，按名称搜索；频道可归属多个频道组。
 * 频道与播放线路在此维护，新建默认未分组；分组归属在频道组详情页维护，TXT 导入导出在「直播分组」页。
 */
export default function LiveChannels() {
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [rows, setRows] = useState<ChannelRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");

  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<ChannelRow | null>(null);
  const [channelName, setChannelName] = useState("");
  const [channelLines, setChannelLines] = useState<LiveLine[]>([]);
  const [channelError, setChannelError] = useState<string | null>(null);

  const [deleteChannel, setDeleteChannel] = useState<ChannelRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [groupsRes, channelsRes] = await Promise.all([
        fetch("/api/lives"),
        fetch("/api/lives/channels"),
      ]);
      if (!groupsRes.ok) throw new Error(`HTTP ${groupsRes.status}`);
      if (!channelsRes.ok) throw new Error(`HTTP ${channelsRes.status}`);
      setGroups(((await groupsRes.json()) as { items: LiveGroup[] }).items);
      // 频道库返回全库频道（含未归属任何组的频道），每条已带 groupIds
      setRows(((await channelsRes.json()) as { items: ChannelRow[] }).items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载直播频道失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const groupNameById = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);
  const visibleRows = rows.filter((ch) =>
    ch.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  function openChannelModal(channel: ChannelRow | null) {
    setEditingChannel(channel);
    setChannelName(channel?.name ?? "");
    setChannelLines(channel?.urls.length ? channel.urls : [{ url: "" }]);
    setChannelError(null);
    setChannelModalOpen(true);
  }

  async function handleSaveChannel(e: FormEvent) {
    e.preventDefault();
    if (!channelName.trim()) return setChannelError("请输入频道名称");
    if (!isLinesValid(channelLines)) {
      return setChannelError("每条线路都需填写以 http(s):// 开头的地址，且至少一条");
    }

    const res = await fetch(
      editingChannel ? `/api/lives/channels/${editingChannel.id}` : "/api/lives/channels",
      {
        method: editingChannel ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: channelName.trim(), urls: channelLines }),
      },
    );
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return setChannelError(body.error ?? "保存失败");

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

  if (loading) return <Spinner />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>直播频道</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => openChannelModal(null)}>
            <Plus />
            添加频道
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <Alert variant="info" className="mb-4">
          <Info />
          <AlertDescription>
            一个频道可归属多个频道组；分组归属请在频道组详情页维护。加入订阅的组会输出到直播地址。
          </AlertDescription>
        </Alert>
        {rows.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Input
              placeholder="按频道名称搜索"
              className="w-56"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="text-xs text-muted-foreground">共 {visibleRows.length} 个频道</span>
          </div>
        )}
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            还没有频道，点击右上角「添加频道」创建。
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
                          <button
                            key={gid}
                            type="button"
                            aria-label={`查看频道组 ${groupNameById.get(gid) ?? gid}`}
                            onClick={() => { window.location.hash = `#/liveGroups/${gid}`; }}
                          >
                            <Badge className="cursor-pointer">{groupNameById.get(gid) ?? gid}</Badge>
                          </button>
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
