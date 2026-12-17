import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import type { LiveGroup, LiveSubscription } from "@tvbox-hub/shared";
import { validateLiveSubscriptionSlug } from "@tvbox-hub/shared";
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
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface SubscriptionForm {
  name: string;
  slug: string;
  epg: string;
  playerType: string;
}

const EMPTY_FORM: SubscriptionForm = { name: "", slug: "", epg: "", playerType: "" };

/** 直播订阅：把若干频道组按顺序组合起来，对外提供 TXT 订阅地址 */
export default function LiveSubscriptions() {
  const [items, setItems] = useState<LiveSubscription[]>([]);
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [loading, setLoading] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LiveSubscription | null>(null);
  const [form, setForm] = useState<SubscriptionForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [memberTarget, setMemberTarget] = useState<LiveSubscription | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<LiveSubscription | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [subRes, groupRes] = await Promise.all([
        fetch("/api/live-subscriptions"),
        fetch("/api/lives"),
      ]);
      if (!subRes.ok) throw new Error(`加载订阅失败：HTTP ${subRes.status}`);
      const subBody = (await subRes.json()) as { items: LiveSubscription[] };
      setItems(subBody.items);
      if (groupRes.ok) {
        const groupBody = (await groupRes.json()) as { items: LiveGroup[] };
        setGroups(groupBody.items);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openForm(sub: LiveSubscription | null) {
    setEditing(sub);
    setForm({
      name: sub?.name ?? "",
      slug: sub?.slug ?? "",
      epg: sub?.epg ?? "",
      playerType: sub?.playerType != null ? String(sub.playerType) : "",
    });
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const name = form.name.trim();
    const slug = form.slug.trim();
    if (!name) return setFormError("请输入订阅名称");
    if (!editing) {
      const err = validateLiveSubscriptionSlug(slug);
      if (err) return setFormError(err);
    }
    const playerType = form.playerType.trim();
    if (playerType && !/^-?\d+$/.test(playerType)) return setFormError("playerType 必须是整数");
    const res = await fetch(editing ? `/api/live-subscriptions/${editing.id}` : "/api/live-subscriptions", {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        ...(!editing ? { slug } : {}),
        epg: form.epg.trim(),
        playerType: playerType ? Number(playerType) : null,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return setFormError(body.error ?? "保存失败");
    toast.success(editing ? "订阅已更新" : "订阅已创建");
    setFormOpen(false);
    await load();
  }

  function openMembers(sub: LiveSubscription) {
    setMemberTarget(sub);
    setSelectedIds(sub.groups.map((g) => g.id));
  }

  function move(index: number, delta: number) {
    setSelectedIds((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  }

  async function handleSaveMembers() {
    if (!memberTarget) return;
    const res = await fetch(`/api/live-subscriptions/${memberTarget.id}/groups`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupIds: selectedIds }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(body.error ?? "保存成员失败");
      return;
    }
    toast.success("频道组已保存");
    setMemberTarget(null);
    await load();
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/live-subscriptions/${deleteTarget.id}`, { method: "DELETE" });
    if (!res.ok) return toast.error("删除失败");
    toast.success("订阅已删除");
    setDeleteTarget(null);
    await load();
  }

  const address = (slug: string) => `${window.location.origin}/api/live/s/${slug}.txt`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>直播订阅</CardTitle>
        <div className="flex justify-end">
          <Button onClick={() => openForm(null)}>
            <Plus />
            新建订阅
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">还没有直播订阅</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>slug</TableHead>
                <TableHead>频道组</TableHead>
                <TableHead>订阅地址</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((sub) => (
                <TableRow key={sub.id}>
                  <TableCell className="font-medium">{sub.name}</TableCell>
                  <TableCell className="font-mono text-xs">{sub.slug}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {sub.groups.length} 组
                    {sub.groups.length > 0 && (
                      <div className="text-xs">{sub.groups.map((g) => g.name).join(" → ")}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(address(sub.slug));
                        toast.success("订阅地址已复制");
                      }}
                    >
                      <Copy />
                      复制地址
                    </Button>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-0.5">
                      <Button variant="link" size="sm" onClick={() => openMembers(sub)}>
                        频道组
                      </Button>
                      <Button variant="link" size="sm" onClick={() => openForm(sub)}>
                        编辑
                      </Button>
                      <Button variant="link-danger" size="sm" onClick={() => setDeleteTarget(sub)}>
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

      {/* 新建 / 编辑 */}
      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑订阅" : "新建订阅"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sub-name">订阅名称</Label>
              <Input
                id="sub-name"
                value={form.name}
                maxLength={50}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sub-slug">slug（创建后不可改）</Label>
              <Input
                id="sub-slug"
                value={form.slug}
                disabled={!!editing}
                placeholder="如：home-live"
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-epg">EPG 地址（可选）</Label>
                <Input
                  id="sub-epg"
                  value={form.epg}
                  onChange={(e) => setForm({ ...form, epg: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-player">playerType（可选）</Label>
                <Input
                  id="sub-player"
                  value={form.playerType}
                  placeholder="如：1"
                  onChange={(e) => setForm({ ...form, playerType: e.target.value })}
                />
              </div>
            </div>
            {formError && <p className="text-xs text-danger">{formError}</p>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                取消
              </Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 频道组成员：勾选 + 上下调整顺序 */}
      <Dialog open={memberTarget !== null} onOpenChange={(open) => !open && setMemberTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>频道组：{memberTarget?.name ?? ""}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {groups.length === 0 && (
              <p className="text-sm text-muted-foreground">还没有频道组，请先在「频道分组」页创建。</p>
            )}
            {groups.map((g) => {
              const index = selectedIds.indexOf(g.id);
              return (
                <div key={g.id} className="flex items-center gap-2 rounded-base border border-border px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label={`选择分组 ${g.name}`}
                    checked={index >= 0}
                    onChange={(e) =>
                      setSelectedIds((prev) =>
                        e.target.checked ? [...prev, g.id] : prev.filter((id) => id !== g.id),
                      )
                    }
                  />
                  <span className="flex-1 text-sm">{g.name}</span>
                  {index >= 0 && (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => move(index, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => move(index, 1)}>
                        <ArrowDown />
                      </Button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setMemberTarget(null)}>
              取消
            </Button>
            <Button onClick={() => void handleSaveMembers()}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该直播订阅？</AlertDialogTitle>
            <AlertDialogDescription>
              订阅地址会随即失效；频道组本身不受影响。
            </AlertDialogDescription>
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
