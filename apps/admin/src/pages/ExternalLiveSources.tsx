import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Activity, Eye, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import {
  EXTERNAL_LIVE_CATEGORIES,
  EXTERNAL_LIVE_CATEGORY_LABELS,
  type ExternalLiveCategory,
  type ExternalLiveSource,
  type HealthStatus,
} from "@tvbox-hub/shared";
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
import { ExternalLink } from "@/components/external-link";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const HEALTH_LABELS: Record<HealthStatus, { label: string; variant: "default" | "ok" | "danger" }> = {
  unknown: { label: "未测", variant: "default" },
  ok: { label: "可用", variant: "ok" },
  failed: { label: "失效", variant: "danger" },
};

interface FormState {
  name: string;
  url: string;
  type: string;
  epg: string;
  playerType: string;
}

const EMPTY: FormState = { name: "", url: "", type: "", epg: "", playerType: "" };

/** 外部直播源列表：外部订阅条目落成的一等实体，详情里显式抓取并解析导入 */
export default function ExternalLiveSources() {
  const [items, setItems] = useState<ExternalLiveSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExternalLiveSource | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExternalLiveSource | null>(null);
  const [filter, setFilter] = useState<ExternalLiveCategory | "all">("all");
  const [healthFilter, setHealthFilter] = useState<HealthStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState<"check" | "delete" | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/external-live-sources");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setItems(((await res.json()) as { items: ExternalLiveSource[] }).items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openForm(item: ExternalLiveSource | null) {
    setEditing(item);
    setForm({
      name: item?.name ?? "",
      url: item?.url ?? "",
      type: item?.type ?? "",
      epg: item?.epg ?? "",
      playerType: item?.playerType != null ? String(item.playerType) : "",
    });
    setError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const playerType = form.playerType.trim();
    if (playerType && !/^-?\d+$/.test(playerType)) return setError("playerType 必须是整数");
    const res = await fetch(
      editing ? `/api/external-live-sources/${editing.id}` : "/api/external-live-sources",
      {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          ...(!editing ? { url: form.url.trim() } : {}),
          type: form.type.trim(),
          epg: form.epg.trim(),
          playerType: playerType ? Number(playerType) : null,
        }),
      },
    );
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      hasSnapshot?: boolean;
    };
    if (!res.ok) return setError(body.error ?? "保存失败");
    setFormOpen(false);
    if (!editing && body.hasSnapshot === false) {
      toast.warning("已添加，但首次拉取失败，可稍后点「重新拉取」补抓");
    } else {
      toast.success(editing ? "已更新" : "已添加并抓取");
    }
    await load();
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/external-live-sources/${deleteTarget.id}`, { method: "DELETE" });
    if (!res.ok) return toast.error("删除失败");
    toast.success("已删除");
    setDeleteTarget(null);
    await load();
  }

  async function handleCheck(item: ExternalLiveSource) {
    setCheckingId(item.id);
    try {
      const res = await fetch(`/api/external-live-sources/${item.id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return toast.error(body.error ?? "检测失败");
      // 检测已落库健康状态，刷新列表使健康列同步
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "检测失败");
    } finally {
      setCheckingId(null);
    }
  }

  async function handleBatchCheck() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    setBatchBusy("check");
    try {
      const res = await fetch("/api/external-live-sources/batch/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        checked?: number;
        missing?: number;
        results?: Array<{ ok: boolean }>;
        error?: string;
      };
      if (!res.ok) return toast.error(body.error ?? "批量检测失败");
      const failed = body.results?.filter((r) => !r.ok).length ?? 0;
      toast.success(
        `已检测 ${body.checked ?? 0} 个，其中 ${failed} 个不通` +
          (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "批量检测失败");
    } finally {
      setBatchBusy(null);
    }
  }

  async function handleBatchDelete() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    setBatchBusy("delete");
    try {
      const res = await fetch("/api/external-live-sources/batch/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        deleted?: number;
        missing?: number;
        error?: string;
      };
      if (!res.ok) return toast.error(body.error ?? "批量删除失败");
      toast.success(
        `已删除 ${body.deleted ?? 0} 个` + (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      setBatchDeleteOpen(false);
      setSelectedIds(new Set());
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "批量删除失败");
    } finally {
      setBatchBusy(null);
    }
  }

  const visibleItems = items.filter(
    (item) =>
      (!search || item.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())) &&
      (filter === "all" || item.category === filter) &&
      (healthFilter === "all" || item.healthStatus === healthFilter),
  );

  // 筛选条件变化时清空勾选，保证勾选始终落在当前筛选结果内
  useEffect(() => {
    setSelectedIds(new Set());
  }, [search, filter, healthFilter]);

  function toggleSelected(id: number, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedIds(new Set(visibleItems.map((item) => item.id)));
  }

  function invertSelectedVisible() {
    setSelectedIds((prev) => {
      const next = new Set<number>();
      for (const item of visibleItems) {
        if (!prev.has(item.id)) next.add(item.id);
      }
      return next;
    });
  }

  function exitBatchMode() {
    setBatchMode(false);
    setSelectedIds(new Set());
  }

  function renderHealth(item: ExternalLiveSource) {
    const health = HEALTH_LABELS[item.healthStatus] ?? HEALTH_LABELS.unknown!;
    return (
      <div className="flex items-center gap-1.5" title={item.lastCheck?.reason ?? undefined}>
        <Badge variant={health.variant}>{health.label}</Badge>
        {item.lastCheck?.latencyMs != null && (
          <span className="tabular-nums text-xs text-muted-foreground">
            {item.lastCheck.latencyMs}ms
          </span>
        )}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>外部直播源</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {batchMode ? (
            <>
              <Button variant="ghost" onClick={exitBatchMode}>
                取消勾选
              </Button>
              <Button variant="ghost" onClick={selectAllVisible}>
                全选
              </Button>
              <Button variant="ghost" onClick={invertSelectedVisible}>
                反选
              </Button>
              <span className="text-xs tabular-nums text-muted-foreground">
                已选 {selectedIds.size}/{visibleItems.length}
              </span>
              <Button
                variant="secondary"
                disabled={batchBusy !== null || selectedIds.size === 0}
                onClick={() => void handleBatchCheck()}
              >
                {batchBusy === "check" ? <Loader2 className="animate-spin" /> : <Activity />}
                批量检测
              </Button>
              <Button
                variant="destructive"
                disabled={batchBusy !== null || selectedIds.size === 0}
                onClick={() => setBatchDeleteOpen(true)}
              >
                {batchBusy === "delete" ? <Loader2 className="animate-spin" /> : <Trash2 />}
                批量删除
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setBatchMode(true)}>
              批量操作
            </Button>
          )}
          <Button onClick={() => openForm(null)}>
            <Plus />
            添加外部直播源
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-center gap-2">
            <Input
              placeholder="按名称搜索"
              className="w-48"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              value={filter}
              onValueChange={(v) => setFilter(v as ExternalLiveCategory | "all")}
            >
              <SelectTrigger className="w-28" aria-label="类型筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部类型</SelectItem>
                {EXTERNAL_LIVE_CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {EXTERNAL_LIVE_CATEGORY_LABELS[cat]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={healthFilter}
              onValueChange={(v) => setHealthFilter(v as HealthStatus | "all")}
            >
              <SelectTrigger className="w-28" aria-label="健康筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                <SelectItem value="ok">可用</SelectItem>
                <SelectItem value="failed">失效</SelectItem>
                <SelectItem value="unknown">未测</SelectItem>
              </SelectContent>
            </Select>
        </div>
        <p className="mb-3 text-xs text-subtle">
          外部直播源保存订阅地址：首次添加会自动抓取一次并识别格式；查看与解析只读最近快照，可随时重新拉取、勾选导入频道。
        </p>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">还没有外部直播源</p>
        ) : visibleItems.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">当前筛选下没有外部直播源</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {batchMode && <TableHead className="w-10">选择</TableHead>}
                <TableHead>名称</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>订阅地址</TableHead>
                <TableHead>状态（延迟）</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleItems.map((item) => (
                <TableRow key={item.id}>
                  {batchMode && (
                    <TableCell>
                      <Checkbox
                        checked={selectedIds.has(item.id)}
                        onCheckedChange={(checked) => toggleSelected(item.id, checked === true)}
                        aria-label={`选择 ${item.name}`}
                      />
                    </TableCell>
                  )}
                  <TableCell className="font-medium">{item.name}</TableCell>
                  <TableCell>
                    {item.category ? (
                      <Badge variant="outline">{EXTERNAL_LIVE_CATEGORY_LABELS[item.category]}</Badge>
                    ) : (
                      <span className="text-xs text-subtle">未识别</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-80 truncate font-mono text-xs text-muted-foreground">
                    <ExternalLink href={item.url} className="text-muted-foreground" />
                  </TableCell>
                  <TableCell>{renderHealth(item)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="查看详情"
                        aria-label={`查看详情 ${item.name}`}
                        onClick={() => {
                          window.location.hash = `#/external-live/${item.id}`;
                        }}
                      >
                        <Eye />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="检测"
                        aria-label={`检测 ${item.name}`}
                        disabled={checkingId === item.id}
                        onClick={() => void handleCheck(item)}
                      >
                        {checkingId === item.id ? <Loader2 className="animate-spin" /> : <Activity />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="编辑"
                        aria-label={`编辑 ${item.name}`}
                        onClick={() => openForm(item)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="link-danger"
                        size="icon"
                        title="删除"
                        aria-label={`删除 ${item.name}`}
                        onClick={() => setDeleteTarget(item)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {items.length > 0 && <p className="mt-2 text-xs text-subtle">共 {items.length} 个外部直播源</p>}
      </CardContent>

      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑外部直播源" : "添加外部直播源"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="els-name">名称</Label>
              <Input id="els-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="els-url">订阅地址</Label>
              <Input
                id="els-url"
                value={form.url}
                disabled={!!editing}
                placeholder="https://example.com/live.txt"
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="els-type">type</Label>
                <Input id="els-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="els-epg">epg</Label>
                <Input id="els-epg" value={form.epg} onChange={(e) => setForm({ ...form, epg: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="els-player">playerType</Label>
                <Input
                  id="els-player"
                  value={form.playerType}
                  onChange={(e) => setForm({ ...form, playerType: e.target.value })}
                />
              </div>
            </div>
            {error && <p className="text-xs text-danger">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                取消
              </Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该外部直播源？</AlertDialogTitle>
            <AlertDialogDescription>快照与解析结果一并删除，已导入的频道不受影响。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()}>
              <Trash2 />
              确定删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={batchDeleteOpen} onOpenChange={(open) => setBatchDeleteOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>批量删除已勾选的外部直播源？</AlertDialogTitle>
            <AlertDialogDescription>
              将删除已勾选的 {selectedIds.size} 个外部直播源；快照与解析结果一并删除，已导入的频道不受影响。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={batchBusy !== null}>取消</AlertDialogCancel>
            <AlertDialogAction disabled={batchBusy !== null} onClick={() => void handleBatchDelete()}>
              {batchBusy === "delete" ? <Loader2 className="animate-spin" /> : <Trash2 />}
              确定删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
