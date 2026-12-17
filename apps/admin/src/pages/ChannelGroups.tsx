import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Copy, Download, Info, Plus, Trash2, Upload, UserMinus, UserPlus } from "lucide-react";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import { LiveLineEditor, isLinesValid } from "@/components/live-line-editor";

type ChannelLite = LiveChannel & { groupIds: number[] };

/**
 * 频道分组页：维护频道组（名称/密码）、TXT 导入导出，并管理组内频道归属。
 * 频道可归属多个组：本页可将已有频道加入/移出本组、新增频道并选择归属。
 */
export default function ChannelGroups() {
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");

  /* 分组弹窗 */
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<LiveGroup | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupPassword, setGroupPassword] = useState("");
  const [groupError, setGroupError] = useState<string | null>(null);

  /* TXT */
  const [txtModalOpen, setTxtModalOpen] = useState(false);
  const [txtMode, setTxtMode] = useState<"import" | "export">("import");
  const [importText, setImportText] = useState("");
  const [exportText, setExportText] = useState("");
  const [importingTxt, setImportingTxt] = useState(false);

  /* 频道清单弹窗 */
  const [channelsGroupId, setChannelsGroupId] = useState<number | null>(null);
  const channelsGroup = groups.find((g) => g.id === channelsGroupId) ?? null;

  /* 新增/编辑频道弹窗 */
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannelId, setEditingChannelId] = useState<number | null>(null);
  const [channelName, setChannelName] = useState("");
  const [channelLines, setChannelLines] = useState<LiveLine[]>([]);
  const [channelGroupIds, setChannelGroupIds] = useState<number[]>([]);
  const [channelError, setChannelError] = useState<string | null>(null);

  /* 加入已有频道弹窗 */
  const [addExistingOpen, setAddExistingOpen] = useState(false);
  const [addExistingSelected, setAddExistingSelected] = useState<number[]>([]);

  /* 删除分组确认 */
  const [deleteGroup, setDeleteGroup] = useState<LiveGroup | null>(null);

  const visibleGroups = groups.filter((g) =>
    g.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  // 全库频道（按 id 去重）及其所属组，供「加入已有频道」与「所属组勾选」使用
  const allChannels = useMemo<ChannelLite[]>(() => {
    const map = new Map<number, ChannelLite>();
    for (const g of groups) {
      for (const ch of g.channels) {
        const existing = map.get(ch.id);
        if (existing) existing.groupIds.push(g.id);
        else map.set(ch.id, { ...ch, groupIds: [g.id] });
      }
    }
    return [...map.values()];
  }, [groups]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/lives");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setGroups(((await res.json()) as { items: LiveGroup[] }).items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载频道分组失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openGroupModal(group: LiveGroup | null) {
    setEditingGroup(group);
    setGroupName(group?.name ?? "");
    setGroupPassword(group?.password ?? "");
    setGroupError(null);
    setGroupModalOpen(true);
  }

  async function handleSaveGroup(e: FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) return setGroupError("请输入分组名称");
    const url = editingGroup ? `/api/lives/${editingGroup.id}` : "/api/lives";
    const res = await fetch(url, {
      method: editingGroup ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: groupName.trim(), password: groupPassword.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return setGroupError(body.error ?? "保存失败");
    toast.success(editingGroup ? "分组已更新" : "分组已添加");
    setGroupModalOpen(false);
    setEditingGroup(null);
    await load();
  }

  async function handleDeleteGroup(group: LiveGroup) {
    const res = await fetch(`/api/lives/${group.id}`, { method: "DELETE" });
    if (!res.ok) return toast.error("删除失败");
    toast.success("分组已删除，频道本身已保留");
    setDeleteGroup(null);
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
      if (!res.ok) return toast.error(body.error ?? "导入失败");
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

  function openNewChannel() {
    setEditingChannelId(null);
    setChannelName("");
    setChannelLines([{ url: "" }]);
    setChannelGroupIds(channelsGroupId !== null ? [channelsGroupId] : []);
    setChannelError(null);
    setChannelModalOpen(true);
  }

  function openEditChannel(ch: ChannelLite) {
    setEditingChannelId(ch.id);
    setChannelName(ch.name);
    setChannelLines(ch.urls.length ? ch.urls : [{ url: "" }]);
    setChannelGroupIds([...ch.groupIds]);
    setChannelError(null);
    setChannelModalOpen(true);
  }

  async function handleSaveChannel(e: FormEvent) {
    e.preventDefault();
    if (!channelName.trim()) return setChannelError("请输入频道名称");
    if (!isLinesValid(channelLines)) {
      return setChannelError("每条线路都需填写以 http(s):// 开头的地址，且至少一条");
    }
    if (channelGroupIds.length === 0) return setChannelError("请至少选择一个频道组");

    const baseUrl = editingChannelId
      ? `/api/lives/channels/${editingChannelId}`
      : `/api/lives/${channelGroupIds[0]}/channels`;
    const res = await fetch(baseUrl, {
      method: editingChannelId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: channelName.trim(), urls: channelLines }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; id?: number };
    if (!res.ok) return setChannelError(body.error ?? "保存失败");

    const channelId = editingChannelId ?? body.id!;
    const grpRes = await fetch(`/api/lives/channels/${channelId}/groups`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupIds: channelGroupIds }),
    });
    if (!grpRes.ok) {
      const gbody = (await grpRes.json().catch(() => ({}))) as { error?: string };
      return setChannelError(gbody.error ?? "保存分组归属失败");
    }
    toast.success(editingChannelId ? "频道已更新" : "频道已添加");
    setChannelModalOpen(false);
    await load();
  }

  /** 把频道从本组移出（取消关联），不删频道 */
  async function handleRemoveFromGroup(ch: ChannelLite) {
    if (channelsGroupId === null) return;
    const next = ch.groupIds.filter((id) => id !== channelsGroupId);
    const res = await fetch(`/api/lives/channels/${ch.id}/groups`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupIds: next }),
    });
    if (!res.ok) return toast.error("移出失败");
    toast.success(`「${ch.name}」已从本组移出`);
    await load();
  }

  function openAddExisting() {
    setAddExistingSelected([]);
    setAddExistingOpen(true);
  }

  /** 已有频道加入本组：在原归属基础上追加本组 */
  async function handleAddExisting() {
    if (channelsGroupId === null || addExistingSelected.length === 0) return;
    for (const channelId of addExistingSelected) {
      const ch = allChannels.find((c) => c.id === channelId);
      const next = [...new Set([...(ch?.groupIds ?? []), channelsGroupId])];
      const res = await fetch(`/api/lives/channels/${channelId}/groups`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupIds: next }),
      });
      if (!res.ok) return toast.error("加入失败，请重试");
    }
    toast.success(`已加入 ${addExistingSelected.length} 个频道`);
    setAddExistingOpen(false);
    await load();
  }

  const existingCandidates = allChannels.filter(
    (ch) => channelsGroupId !== null && !ch.groupIds.includes(channelsGroupId),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>频道分组</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => void openImport()}><Upload />导入 TXT</Button>
          <Button variant="ghost" onClick={() => void openExport()}><Download />导出 TXT</Button>
          <Button onClick={() => openGroupModal(null)}><Plus />添加分组</Button>
        </div>
      </CardHeader>
      <CardContent>
        <Alert variant="info" className="mb-4">
          <Info />
          <AlertDescription>
            频道分组对应 TXT 中的「组名,#genre#」行，可设访问密码；一个频道可归属多个组。点「频道数」管理组内频道。
          </AlertDescription>
        </Alert>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input
            placeholder="按分组名称搜索"
            className="w-56"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {loading ? (
          <Spinner />
        ) : groups.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">还没有频道分组</p>
        ) : visibleGroups.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">未找到匹配的频道分组</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>密码</TableHead>
                <TableHead>频道数</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleGroups.map((g) => (
                <TableRow key={g.id}>
                  <TableCell className="font-medium">{g.name}</TableCell>
                  <TableCell>
                    {g.password ? <Badge variant="warning">有密码</Badge> : <span className="text-muted-foreground">-</span>}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <Button variant="link" size="sm" aria-label={`管理 ${g.name} 的频道`} onClick={() => setChannelsGroupId(g.id)}>
                      {g.channels.length}
                    </Button>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      <Button variant="link" size="sm" onClick={() => openGroupModal(g)}>编辑</Button>
                      <Button variant="link-danger" size="sm" onClick={() => setDeleteGroup(g)}>删除</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* 分组弹窗 */}
      <Dialog open={groupModalOpen} onOpenChange={(open) => { setGroupModalOpen(open); if (!open) setEditingGroup(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editingGroup ? "编辑分组" : "添加分组"}</DialogTitle></DialogHeader>
          <form onSubmit={handleSaveGroup} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="group-name">分组名称</Label>
              <Input id="group-name" placeholder="如：央视频道" maxLength={50} value={groupName} onChange={(e) => setGroupName(e.target.value)} />
              <Label htmlFor="group-password">分组密码（可选）</Label>
              <Input id="group-password" placeholder="填写后该分组需密码，TXT 中写作「组名_密码」" value={groupPassword} onChange={(e) => setGroupPassword(e.target.value)} />
              {groupError && <p className="text-xs text-danger">{groupError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setGroupModalOpen(false)}>取消</Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* TXT 导入/导出 */}
      <Dialog open={txtModalOpen} onOpenChange={setTxtModalOpen}>
        <DialogContent className="w-[min(92vw,40rem)]">
          <DialogHeader><DialogTitle>{txtMode === "import" ? "导入直播源 TXT" : "导出直播源 TXT"}</DialogTitle></DialogHeader>
          {txtMode === "import" ? (
            <form onSubmit={(e) => { e.preventDefault(); void handleImportTxt(); }} className="flex flex-col gap-3">
              <Alert variant="info">
                <Info />
                <AlertDescription>
                  txt 格式：分组行「组名[_密码],#genre#」，频道行「频道名,地址1$线路名#地址2」。同名分组归并、同名频道跨组归属、线路合并去重。
                </AlertDescription>
              </Alert>
              <Textarea rows={12} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={"央视频道,#genre#\nCCTV-1,http://a.example.com/cctv1.m3u8"} />
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setTxtModalOpen(false)}>取消</Button>
                <Button type="submit" disabled={importingTxt}>导入</Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>含全部频道/分组，备份用途</span>
                <Button variant="secondary" size="sm" onClick={() => { void navigator.clipboard.writeText(exportText); toast.success("已复制全部内容"); }}><Copy />复制</Button>
              </div>
              <pre className="max-h-96 overflow-auto rounded-base bg-muted p-4 text-xs leading-relaxed break-all whitespace-pre-wrap">{exportText}</pre>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 频道清单 */}
      <Dialog open={channelsGroup !== null} onOpenChange={(open) => !open && setChannelsGroupId(null)}>
        <DialogContent className="w-[min(92vw,44rem)]">
          <DialogHeader>
            <DialogTitle>
              {channelsGroup?.name} 的频道
              <span className="ml-2 text-sm font-normal tabular-nums text-muted-foreground">{channelsGroup?.channels.length ?? 0} 个</span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={openNewChannel}><Plus />新增频道</Button>
            <Button size="sm" variant="secondary" onClick={openAddExisting}><UserPlus />加入已有频道</Button>
          </div>
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
            {channelsGroup?.channels.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">该组还没有频道。</p>
            )}
            {channelsGroup?.channels.map((ch) => {
              const lite = allChannels.find((c) => c.id === ch.id) ?? { ...ch, groupIds: [channelsGroupId!] };
              return (
                <div key={ch.id} className="flex items-center gap-2 rounded-base border border-border bg-surface px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">{ch.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{ch.urls.length} 路</span>
                  <span className="shrink-0 text-xs text-subtle">{lite.groupIds.length} 组</span>
                  <Button variant="link" size="sm" onClick={() => openEditChannel(lite)}>线路</Button>
                  <Button variant="link" size="sm" onClick={() => void handleRemoveFromGroup(lite)}>移出本组</Button>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* 新增/编辑频道：复用结构化线路编辑器 + 归属多选 */}
      <Dialog open={channelModalOpen} onOpenChange={(open) => { setChannelModalOpen(open); if (!open) setEditingChannelId(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editingChannelId ? "编辑频道线路与归属" : "新增频道"}</DialogTitle></DialogHeader>
          <form onSubmit={handleSaveChannel} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="group-channel-name">频道名称</Label>
              <Input id="group-channel-name" placeholder="如：CCTV-1" maxLength={50} value={channelName} onChange={(e) => setChannelName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>播放线路（拖拽排序，可增删）</Label>
              <LiveLineEditor lines={channelLines} onChange={setChannelLines} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>所属频道组（可多选）</Label>
              <ul className="flex max-h-36 flex-col gap-0.5 overflow-auto rounded-base border border-border p-1.5">
                {groups.map((g) => (
                  <li key={g.id} className="flex items-center gap-2.5 rounded-base px-2 py-1 hover:bg-muted">
                    <Checkbox
                      id={`gc-group-${g.id}`}
                      checked={channelGroupIds.includes(g.id)}
                      onCheckedChange={(checked) =>
                        setChannelGroupIds((prev) =>
                          checked ? [...prev, g.id] : prev.filter((id) => id !== g.id),
                        )
                      }
                      aria-label={`选择分组 ${g.name}`}
                    />
                    <Label htmlFor={`gc-group-${g.id}`} className="cursor-pointer text-sm">{g.name}</Label>
                  </li>
                ))}
              </ul>
              {channelError && <p className="text-xs text-danger">{channelError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setChannelModalOpen(false)}>取消</Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 加入已有频道 */}
      <Dialog open={addExistingOpen} onOpenChange={(open) => !open && setAddExistingOpen(false)}>
        <DialogContent>
          <DialogHeader><DialogTitle>加入已有频道到「{channelsGroup?.name ?? ""}」</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">选中的频道会在保留原归属的基础上加入本组。</p>
          <ul className="flex max-h-80 flex-col gap-0.5 overflow-auto rounded-base border border-border p-1.5">
            {existingCandidates.length === 0 ? (
              <li className="py-6 text-center text-sm text-muted-foreground">没有可加入的频道</li>
            ) : (
              existingCandidates.map((ch) => (
                <li key={ch.id} className="flex items-center gap-2.5 rounded-base px-2 py-1.5 hover:bg-muted">
                  <Checkbox
                    id={`add-existing-${ch.id}`}
                    checked={addExistingSelected.includes(ch.id)}
                    onCheckedChange={(checked) =>
                      setAddExistingSelected((prev) =>
                        checked ? [...prev, ch.id] : prev.filter((id) => id !== ch.id),
                      )
                    }
                    aria-label={`加入 ${ch.name}`}
                  />
                  <Label htmlFor={`add-existing-${ch.id}`} className="flex min-w-0 flex-1 cursor-pointer flex-col">
                    <span className="text-sm font-medium">{ch.name}</span>
                    <span className="text-xs text-subtle">当前 {ch.groupIds.length} 个组 · {ch.urls.length} 路</span>
                  </Label>
                </li>
              ))
            )}
          </ul>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAddExistingOpen(false)}>取消</Button>
            <Button onClick={() => void handleAddExisting()} disabled={addExistingSelected.length === 0}>
              <UserPlus />加入 {addExistingSelected.length} 个
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除分组 */}
      <AlertDialog open={deleteGroup !== null} onOpenChange={(open) => !open && setDeleteGroup(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除分组？</AlertDialogTitle>
            <AlertDialogDescription>
              删除「{deleteGroup?.name ?? ""}」只会解除频道与该组的归属，频道本身与其他组的归属均保留。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteGroup(deleteGroup!)}><Trash2 />确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
