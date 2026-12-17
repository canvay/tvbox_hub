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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";

type ChannelRow = LiveChannel & { groupId: number; groupName: string };

const lineText = (line: LiveLine) => (line.name ? `${line.url}$${line.name}` : line.url);

/**
 * 直播频道：全库频道平铺列表，可按频道分组筛选；频道与播放线路的维护在此完成。
 * 频道分组本身的维护与 TXT 导入导出在「频道分组」页。
 */
export default function LiveChannels() {
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterGroupId, setFilterGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");

  /* 频道弹窗 */
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<ChannelRow | null>(null);
  const [channelName, setChannelName] = useState("");
  const [urlsText, setUrlsText] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
  const [channelError, setChannelError] = useState<string | null>(null);

  /* 线路列表弹窗 */
  const [linesModalChannel, setLinesModalChannel] = useState<ChannelRow | null>(null);

  /* 删除确认 */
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

  const rows = useMemo<ChannelRow[]>(
    () =>
      groups.flatMap((g) =>
        g.channels.map((ch) => ({ ...ch, groupId: g.id, groupName: g.name })),
      ),
    [groups],
  );
  const visibleRows = rows.filter(
    (ch) =>
      (filterGroupId === null || ch.groupId === filterGroupId) &&
      ch.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  function openChannelModal(channel: ChannelRow | null) {
    setEditingChannel(channel);
    setChannelName(channel?.name ?? "");
    setUrlsText(channel?.urls.map(lineText).join("\n") ?? "");
    setSelectedGroupId(channel?.groupId ?? groups[0]?.id ?? null);
    setChannelError(null);
    setChannelModalOpen(true);
  }

  async function handleSaveChannel(e: FormEvent) {
    e.preventDefault();
    if (!channelName.trim()) {
      setChannelError("请输入频道名称");
      return;
    }
    const urls = urlsText.split(/\r?\n/).map((u) => u.trim()).filter(Boolean);
    if (urls.length === 0) {
      setChannelError("请至少输入一个地址");
      return;
    }
    if (selectedGroupId === null) {
      setChannelError("请选择所属频道分组");
      return;
    }
    const url = editingChannel
      ? `/api/lives/channels/${editingChannel.id}`
      : `/api/lives/${selectedGroupId}/channels`;
    const res = await fetch(url, {
      method: editingChannel ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: channelName.trim(), urls }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setChannelError(body.error ?? "保存失败");
      return;
    }
    toast.success(editingChannel ? "频道已更新" : "频道已添加");
    setChannelModalOpen(false);
    setEditingChannel(null);
    await load();
  }

  async function handleDeleteChannel(channel: ChannelRow) {
    const res = await fetch(`/api/lives/channels/${channel.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("删除失败");
      return;
    }
    toast.success("频道已删除");
    await load();
  }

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
            加入方案的频道会输出到直播地址（repo.json 的 lives 自动指向它），未加入的仅保留数据。
          </AlertDescription>
        </Alert>
        {loading ? (
          <Spinner />
        ) : (
          <>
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
                  onValueChange={(value) =>
                    setFilterGroupId(value === "all" ? null : Number(value))
                  }
                >
                  <SelectTrigger className="w-40" aria-label="分组筛选">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部分组</SelectItem>
                    {groups.map((g) => (
                      <SelectItem key={g.id} value={String(g.id)}>
                        {g.name}
                      </SelectItem>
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
                        <Badge>{ch.groupName}</Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        <Button variant="link" size="sm" onClick={() => setLinesModalChannel(ch)}>
                          {ch.urls.length}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-0.5">
                          <Button variant="link" size="sm" onClick={() => openChannelModal(ch)}>
                            编辑
                          </Button>
                          <Button variant="link-danger" size="sm" onClick={() => setDeleteChannel(ch)}>
                            删除
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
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
              <Label htmlFor="channel-group">所属频道分组</Label>
              <select
                id="channel-group"
                className="rounded-base border border-border bg-surface px-2 py-1.5 text-sm"
                value={selectedGroupId === null ? "" : String(selectedGroupId)}
                disabled={editingChannel !== null}
                onChange={(e) => setSelectedGroupId(Number(e.target.value))}
              >
                <option value="" disabled>请选择分组</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              {editingChannel && (
                <p className="text-xs text-muted-foreground">编辑时所属分组不可更改</p>
              )}
            </div>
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
              <Label htmlFor="channel-urls">播放线路（每行一路，可写「地址$线路名」）</Label>
              <Textarea
                id="channel-urls"
                rows={4}
                placeholder={"http://a.example.com/cctv1.m3u8$高清\nhttp://b.example.com/cctv1.m3u8$标清"}
                value={urlsText}
                onChange={(e) => setUrlsText(e.target.value)}
              />
              {channelError && <p className="text-xs text-danger">{channelError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setChannelModalOpen(false)}>
                取消
              </Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 线路列表弹窗 */}
      <Dialog open={linesModalChannel !== null} onOpenChange={(open) => !open && setLinesModalChannel(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {linesModalChannel?.name} 的线路列表
              <span className="ml-2 text-sm font-normal tabular-nums text-muted-foreground">
                {linesModalChannel?.urls.length} 条
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
            {linesModalChannel?.urls.map((line, index) => (
              <div
                key={`${line.url}-${index}`}
                className="rounded-base border border-border bg-surface px-3 py-2 text-sm"
              >
                {line.name && (
                  <div className="mb-1">
                    <Badge>{line.name}</Badge>
                  </div>
                )}
                <p className="break-all text-xs">{line.url}</p>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteChannel !== null} onOpenChange={(open) => !open && setDeleteChannel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该频道？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后{deleteChannel ? `「${deleteChannel.name}」` : ""}将从所有方案成员中移除。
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
