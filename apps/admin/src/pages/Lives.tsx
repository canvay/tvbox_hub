import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Info, Copy, Download, Plus, Upload } from "lucide-react";
import type { LiveLine } from "@tvbox-hub/shared";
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
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";

interface LiveChannel {
  id: number;
  name: string;
  urls: LiveLine[];
}

interface LiveGroupLocal {
  id: number;
  name: string;
  password?: string;
  channels: LiveChannel[];
}

const lineText = (line: LiveLine) => (line.name ? `${line.url}$${line.name}` : line.url);

/**
 * 频道管理：分组/频道/播放线路维护 + txt 导入导出。
 * 加入方案的频道输出到 /api/config/live.txt（TVBox lives 指向它）。
 */
export default function Lives() {
  const [groups, setGroups] = useState<LiveGroupLocal[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);

  /* 分组弹窗 */
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<LiveGroupLocal | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupPassword, setGroupPassword] = useState("");
  const [groupError, setGroupError] = useState<string | null>(null);

  /* 频道弹窗 */
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<LiveChannel | null>(null);
  const [channelName, setChannelName] = useState("");
  const [urlsText, setUrlsText] = useState("");
  const [channelError, setChannelError] = useState<string | null>(null);

  /* txt 导入/导出弹窗 */
  const [txtModalOpen, setTxtModalOpen] = useState(false);
  const [txtMode, setTxtMode] = useState<"import" | "export">("import");
  const [importText, setImportText] = useState("");
  const [importingTxt, setImportingTxt] = useState(false);
  const [exportText, setExportText] = useState("");

  /* 删除确认 */
  const [deleteGroup, setDeleteGroup] = useState<LiveGroupLocal | null>(null);
  const [deleteChannel, setDeleteChannel] = useState<LiveChannel | null>(null);

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/lives");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: LiveGroupLocal[] };
      setGroups(body.items);
      // 保持当前选中分组；若被删则回落到第一个
      setActiveGroupId((prev) =>
        prev !== null && body.items.some((g) => g.id === prev)
          ? prev
          : (body.items[0]?.id ?? null),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载直播源失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openGroupModal(group: LiveGroupLocal | null) {
    setEditingGroup(group);
    setGroupName(group?.name ?? "");
    setGroupPassword(group?.password ?? "");
    setGroupError(null);
    setGroupModalOpen(true);
  }

  async function handleSaveGroup(e: FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) {
      setGroupError("请输入分组名称");
      return;
    }
    const url = editingGroup ? `/api/lives/${editingGroup.id}` : "/api/lives";
    const res = await fetch(url, {
      method: editingGroup ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: groupName.trim(), password: groupPassword.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setGroupError(body.error ?? "保存失败");
      return;
    }
    toast.success(editingGroup ? "分组已更新" : "分组已添加");
    setGroupModalOpen(false);
    setEditingGroup(null);
    await load();
  }

  async function handleDeleteGroup(group: LiveGroupLocal) {
    const res = await fetch(`/api/lives/${group.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("删除失败");
      return;
    }
    toast.success("分组已删除");
    await load();
  }

  function openChannelModal(channel: LiveChannel | null) {
    setEditingChannel(channel);
    setChannelName(channel?.name ?? "");
    setUrlsText(channel?.urls.map(lineText).join("\n") ?? "");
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
    if (!activeGroupId) return;
    const url = editingChannel
      ? `/api/lives/channels/${editingChannel.id}`
      : `/api/lives/${activeGroupId}/channels`;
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

  async function handleDeleteChannel(channel: LiveChannel) {
    const res = await fetch(`/api/lives/channels/${channel.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("删除失败");
      return;
    }
    toast.success("频道已删除");
    await load();
  }

  async function openImport() {
    setTxtMode("import");
    setImportText("");
    setTxtModalOpen(true);
  }

  async function openExport() {
    const res = await fetch("/api/lives/export-txt");
    setExportText(await res.text());
    setTxtMode("export");
    setTxtModalOpen(true);
  }

  async function handleImportTxt() {
    setImportingTxt(true);
    try {
      const res = await fetch("/api/lives/import-txt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: importText }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        groupsCreated?: number;
        channelsCreated?: number;
        urlsMerged?: number;
        warnings?: string[];
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "导入失败");
        return;
      }
      toast.success(
        `导入完成：新建 ${body.groupsCreated} 个分组、${body.channelsCreated} 个频道` +
          (body.urlsMerged ? `，合并 ${body.urlsMerged} 路地址` : "") +
          (body.warnings?.length ? `；${body.warnings.length} 行跳过` : ""),
      );
      setTxtModalOpen(false);
      await load();
    } finally {
      setImportingTxt(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>频道管理</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => void openImport()}>
            <Upload />
            导入 TXT
          </Button>
          <Button variant="ghost" onClick={() => void openExport()}>
            <Download />
            导出 TXT
          </Button>
          <Button onClick={() => openGroupModal(null)}>
            <Plus />
            添加分组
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
          <div className="grid gap-4 md:grid-cols-[minmax(0,7fr)_minmax(0,17fr)]">
            {/* 分组列表 */}
            <div>
              {groups.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">还没有分组</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {groups.map((g) => (
                    <li
                      key={g.id}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-base px-3 py-2 hover:bg-muted"
                      style={
                        g.id === activeGroupId
                          ? { background: "var(--accent)" }
                          : undefined
                      }
                      onClick={() => setActiveGroupId(g.id)}
                    >
                      <div className="min-w-0">
                        <span className="font-medium">{g.name}</span>
                        <span className="ml-1.5 text-xs text-muted-foreground">
                          {g.channels.length} 个频道
                        </span>
                      </div>
                      <Button
                        variant="link-danger"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteGroup(g);
                        }}
                      >
                        删除
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {/* 频道列表 */}
            <div className="rounded-lg border border-border">
              {activeGroup ? (
                <div>
                  <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                    <span className="text-sm font-semibold">频道：{activeGroup.name}</span>
                    <Button variant="secondary" size="sm" onClick={() => openChannelModal(null)}>
                      添加频道
                    </Button>
                  </div>
                  {activeGroup.channels.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">该分组还没有频道</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {activeGroup.channels.map((ch) => (
                        <li key={ch.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                          <div className="min-w-0">
                            <div className="font-medium">{ch.name}</div>
                            <div className="truncate text-xs text-muted-foreground">
                              {ch.urls.length} 路线路：{ch.urls.map(lineText).join("  |  ")}
                            </div>
                          </div>
                          <div className="flex shrink-0 gap-0.5">
                            <Button variant="link" size="sm" onClick={() => openChannelModal(ch)}>
                              编辑
                            </Button>
                            <Button variant="link-danger" size="sm" onClick={() => setDeleteChannel(ch)}>
                              删除
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                  选择左侧分组，或先添加分组
                </p>
              )}
            </div>
          </div>
        )}
      </CardContent>

      {/* 分组弹窗 */}
      <Dialog open={groupModalOpen} onOpenChange={(open) => { setGroupModalOpen(open); if (!open) setEditingGroup(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingGroup ? "编辑分组" : "添加分组"}</DialogTitle>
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

      {/* txt 导入/导出弹窗 */}
      <Dialog open={txtModalOpen} onOpenChange={setTxtModalOpen}>
        <DialogContent className="w-[min(92vw,40rem)]">
          <DialogHeader>
            <DialogTitle>{txtMode === "import" ? "导入直播源 TXT" : "导出直播源 TXT"}</DialogTitle>
          </DialogHeader>
          {txtMode === "import" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleImportTxt();
              }}
              className="flex flex-col gap-3"
            >
              <Alert variant="info">
                <Info />
                <AlertDescription>
                  txt 格式：分组行「组名[_密码],#genre#」，频道行「频道名,地址1$线路名#地址2」。同名分组归并、同频道线路合并。
                </AlertDescription>
              </Alert>
              <Textarea
                rows={12}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={"央视频道,#genre#\nCCTV-1,http://a.example.com/cctv1.m3u8"}
              />
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setTxtModalOpen(false)}>
                  取消
                </Button>
                <Button type="submit" disabled={importingTxt}>
                  导入
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>含全部（含未加入方案的）分组/频道，备份用途</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(exportText);
                    toast.success("已复制全部内容");
                  }}
                >
                  <Copy />
                  复制
                </Button>
              </div>
              <pre
                className="max-h-96 overflow-auto rounded-base bg-muted p-4 text-xs leading-relaxed break-all whitespace-pre-wrap"
              >
                {exportText}
              </pre>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteGroup !== null} onOpenChange={(open) => !open && setDeleteGroup(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除分组及其全部频道？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后{deleteGroup ? `「${deleteGroup.name}」` : ""}下的所有频道一并清除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteGroup(deleteGroup!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
