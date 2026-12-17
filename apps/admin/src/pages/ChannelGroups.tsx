import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Info, Copy, Download, Plus, Upload } from "lucide-react";
import type { LiveGroup } from "@tvbox-hub/shared";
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
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";

/**
 * 频道分组：维护频道组的名称与可选密码，并承载直播源 TXT 导入导出。
 * 频道本身的维护在「直播频道」页完成。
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

  /* txt 导入/导出弹窗 */
  const [txtModalOpen, setTxtModalOpen] = useState(false);
  const [txtMode, setTxtMode] = useState<"import" | "export">("import");
  const [importText, setImportText] = useState("");
  const [importingTxt, setImportingTxt] = useState(false);
  const [exportText, setExportText] = useState("");

  /* 频道列表弹窗 */
  const [channelsModalGroup, setChannelsModalGroup] = useState<LiveGroup | null>(null);

  /* 删除确认 */
  const [deleteGroup, setDeleteGroup] = useState<LiveGroup | null>(null);

  const visibleGroups = groups.filter((g) =>
    g.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/lives");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: LiveGroup[] };
      setGroups(body.items);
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

  async function handleDeleteGroup(group: LiveGroup) {
    const res = await fetch(`/api/lives/${group.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("删除失败");
      return;
    }
    toast.success("分组已删除");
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
        <CardTitle>频道分组</CardTitle>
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
            频道分组对应 TXT 中的「组名,#genre#」行，可设访问密码；频道与播放线路在「直播频道」页维护。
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
                    <Button variant="link" size="sm" onClick={() => setChannelsModalGroup(g)}>
                      {g.channels.length}
                    </Button>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      <Button variant="link" size="sm" onClick={() => openGroupModal(g)}>
                        编辑
                      </Button>
                      <Button variant="link-danger" size="sm" onClick={() => setDeleteGroup(g)}>
                        删除
                      </Button>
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
              <pre className="max-h-96 overflow-auto rounded-base bg-muted p-4 text-xs leading-relaxed break-all whitespace-pre-wrap">
                {exportText}
              </pre>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 频道列表弹窗 */}
      <Dialog open={channelsModalGroup !== null} onOpenChange={(open) => !open && setChannelsModalGroup(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {channelsModalGroup?.name} 的频道列表
              <span className="ml-2 text-sm font-normal tabular-nums text-muted-foreground">
                {channelsModalGroup?.channels.length} 个
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
            {channelsModalGroup?.channels.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-2 rounded-base border border-border bg-surface px-3 py-2 text-sm"
              >
                <span>{ch.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {ch.urls.length} 路
                </span>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteGroup !== null} onOpenChange={(open) => !open && setDeleteGroup(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除分组及其全部频道？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后{deleteGroup ? `「${deleteGroup.name}」` : ""}下的所有频道一并清除（当前 {deleteGroup?.channels.length ?? 0} 个）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteGroup(deleteGroup!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
