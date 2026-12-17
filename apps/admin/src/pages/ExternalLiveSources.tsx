import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Activity, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import {
  EXTERNAL_LIVE_CATEGORIES,
  EXTERNAL_LIVE_CATEGORY_LABELS,
  type ExternalLiveCategory,
  type ExternalLiveSource,
  type ExternalLiveSourceCheckResult,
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
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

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
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [checkResults, setCheckResults] = useState<Record<number, ExternalLiveSourceCheckResult>>({});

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
      const body = (await res.json().catch(() => ({}))) as ExternalLiveSourceCheckResult & {
        error?: string;
      };
      if (!res.ok) return toast.error(body.error ?? "检测失败");
      setCheckResults((prev) => ({ ...prev, [item.id]: body }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "检测失败");
    } finally {
      setCheckingId(null);
    }
  }

  const visibleItems =
    filter === "all" ? items : items.filter((item) => item.category === filter);

  return (
    <Card>
      <CardHeader>
        <CardTitle>外部直播源</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={filter === "all" ? "default" : "ghost"}
            size="sm"
            onClick={() => setFilter("all")}
          >
            全部
          </Button>
          {EXTERNAL_LIVE_CATEGORIES.map((cat) => (
            <Button
              key={cat}
              variant={filter === cat ? "default" : "ghost"}
              size="sm"
              onClick={() => setFilter(cat)}
            >
              {EXTERNAL_LIVE_CATEGORY_LABELS[cat]}
            </Button>
          ))}
          <Button onClick={() => openForm(null)}>
            <Plus />
            添加外部直播源
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-xs text-subtle">
          外部直播源保存订阅地址：首次添加会自动抓取一次并识别格式；查看与解析只读最近快照，可随时重新拉取、勾选导入频道。
        </p>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">还没有外部直播源</p>
        ) : visibleItems.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">该分类下没有外部直播源</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>订阅地址</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleItems.map((item) => (
                <TableRow key={item.id}>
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
                        <Activity />
                      </Button>
                      {checkResults[item.id] && (
                        <span
                          className={
                            checkResults[item.id]!.ok
                              ? "text-xs text-ok"
                              : "text-xs text-danger"
                          }
                          title={checkResults[item.id]!.reason ?? undefined}
                        >
                          {checkResults[item.id]!.ok
                            ? `连通 ${checkResults[item.id]!.latencyMs}ms`
                            : `不通${checkResults[item.id]!.reason ? ` · ${checkResults[item.id]!.reason}` : ""}`}
                        </span>
                      )}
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
    </Card>
  );
}
