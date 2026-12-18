import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { notify, StateEmpty } from "@/components/common";
import { Braces, Copy, Lock, Pencil, Plus, Trash2 } from "lucide-react";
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
import { Spinner } from "@/components/ui/spinner";
import { SortableRows, reorder } from "@/components/sortable-list";
import { cn } from "@/lib/utils";

interface BasicForm {
  name: string;
  slug: string;
  epg: string;
  playerType: string;
}

const EMPTY_FORM: BasicForm = { name: "", slug: "", epg: "", playerType: "" };
const isDefault = (sub: LiveSubscription) => sub.slug === "default";

/** 直播方案页：直播订阅的主从两栏管理（左列表 + 右详情/编辑） */
function LiveSubscriptionsPage() {
  const [items, setItems] = useState<LiveSubscription[]>([]);
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [mode, setMode] = useState<"view" | "edit">("view");

  const [form, setForm] = useState<BasicForm>(EMPTY_FORM);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [groupQuery, setGroupQuery] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<BasicForm>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<LiveSubscription | null>(null);
  const [txtTarget, setTxtTarget] = useState<LiveSubscription | null>(null);
  const [txtContent, setTxtContent] = useState("");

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
        setGroups(((await groupRes.json()) as { items: LiveGroup[] }).items);
      }
      setSelectedId((prev) => {
        if (prev && subBody.items.some((s) => s.id === prev)) return prev;
        return (subBody.items.find(isDefault) ?? subBody.items[0])?.id ?? null;
      });
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = items.find((s) => s.id === selectedId) ?? null;
  const editing = mode === "edit";

  useEffect(() => {
    setMode("view");
    setFormError(null);
  }, [selectedId]);

  function startEdit() {
    if (!current) return;
    setForm({
      name: current.name,
      slug: current.slug,
      epg: current.epg ?? "",
      playerType: current.playerType != null ? String(current.playerType) : "",
    });
    setSelectedIds(current.groups.map((g) => g.id));
    setGroupQuery("");
    setFormError(null);
    setMode("edit");
  }

  function cancelEdit() {
    setMode("view");
    setFormError(null);
  }

  async function handleSave() {
    if (!current) return;
    const name = form.name.trim();
    if (!name) return setFormError("请输入订阅名称");
    const playerType = form.playerType.trim();
    if (playerType && !/^-?\d+$/.test(playerType)) return setFormError("playerType 必须是整数");

    const baseRes = await fetch(`/api/live-subscriptions/${current.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, epg: form.epg.trim(), playerType: playerType ? Number(playerType) : null }),
    });
    if (!baseRes.ok) {
      const body = (await baseRes.json().catch(() => ({}))) as { error?: string };
      return setFormError(body.error ?? "保存基本信息失败");
    }
    const memberRes = await fetch(`/api/live-subscriptions/${current.id}/groups`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupIds: selectedIds }),
    });
    if (!memberRes.ok) {
      const body = (await memberRes.json().catch(() => ({}))) as { error?: string };
      return setFormError(body.error ?? "保存频道组失败");
    }
    notify.success("订阅已保存");
    setMode("view");
    await load();
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const name = createForm.name.trim();
    const slug = createForm.slug.trim();
    if (!name) return setFormError("请输入订阅名称");
    const err = validateLiveSubscriptionSlug(slug);
    if (err) return setFormError(err);
    const playerType = createForm.playerType.trim();
    if (playerType && !/^-?\d+$/.test(playerType)) return setFormError("playerType 必须是整数");
    const res = await fetch("/api/live-subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        slug,
        epg: createForm.epg.trim(),
        playerType: playerType ? Number(playerType) : null,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return setFormError(body.error ?? "创建失败");
    notify.success("订阅已创建");
    setCreateOpen(false);
    setCreateForm(EMPTY_FORM);
    setFormError(null);
    await load();
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/live-subscriptions/${deleteTarget.id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return notify.error(body.error ?? "删除失败");
    }
    notify.success("订阅已删除");
    setDeleteTarget(null);
    await load();
  }

  async function openTxt(sub: LiveSubscription) {
    setTxtTarget(sub);
    setTxtContent("加载中…");
    const res = await fetch(address(sub));
    setTxtContent(res.ok ? await res.text() : `加载失败：HTTP ${res.status}`);
  }

  const address = (sub: LiveSubscription) =>
    isDefault(sub)
      ? `${window.location.origin}/api/config/live.txt`
      : `${window.location.origin}/api/live/s/${sub.slug}.txt`;

  const filteredGroups = groups.filter((g) => {
    const q = groupQuery.trim().toLowerCase();
    return !q || g.name.toLowerCase().includes(q);
  });
  const selectedGroups = selectedIds.flatMap((id) => {
    const g = groups.find((x) => x.id === id);
    return g ? [g] : [];
  });

  if (loading) return <Spinner text="加载直播方案…" />;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,4fr)]">
      {/* 左：订阅列表 */}
      <Card className="self-start">
        <CardHeader>
          <CardTitle>订阅列表</CardTitle>
          <Button size="sm" onClick={() => { setCreateForm(EMPTY_FORM); setFormError(null); setCreateOpen(true); }}>
            <Plus />
            新建订阅
          </Button>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <StateEmpty description="还没有直播订阅" />
          ) : (
            <ul className="flex flex-col gap-1">
              {items.map((sub) => (
                <li
                  key={sub.id}
                  className={cn(
                    "group flex cursor-pointer items-center justify-between gap-2 rounded-base px-3 py-2 hover:bg-muted",
                    sub.id === selectedId && "bg-accent",
                  )}
                  onClick={() => setSelectedId(sub.id)}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium">
                      {sub.name}
                      {isDefault(sub) && <Lock className="size-3.5 text-subtle" />}
                    </div>
                    <div className="truncate font-mono text-xs text-subtle">{address(sub)}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`查看 ${sub.name} 的 TXT`}
                      onClick={(e) => { e.stopPropagation(); void openTxt(sub); }}
                    >
                      <Braces />
                      查看TXT
                    </Button>
                    {!isDefault(sub) && (
                      <Button
                        variant="link-danger"
                        size="sm"
                        onClick={(e) => { e.stopPropagation(); setDeleteTarget(sub); }}
                      >
                        <Trash2 />
                        删除
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* 右：详情 / 编辑 */}
      {current ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {editing ? "编辑订阅" : "订阅详情"}：{current.name}
              {isDefault(current) && <Badge variant="outline">默认方案 · 地址固定</Badge>}
            </CardTitle>
            {!editing && (
              <Button size="sm" aria-label="编辑订阅" data-testid="edit-subscription" onClick={startEdit}>
                <Pencil />
                编辑
              </Button>
            )}
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-name">订阅名称</Label>
                {editing ? (
                  <Input
                    id="sub-name"
                    aria-label="订阅名称"
                    value={form.name}
                    maxLength={50}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                ) : (
                  <div className="rounded-base bg-muted px-2.5 py-1.5 text-sm">{current.name}</div>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>订阅地址（复制填入 TVBox）</Label>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-base bg-muted px-2.5 py-1.5 font-mono text-xs">
                    {address(current)}
                  </code>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="shrink-0"
                    onClick={() => {
                      void navigator.clipboard.writeText(address(current));
                      notify.success("订阅地址已复制");
                    }}
                  >
                    <Copy />
                    复制
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-epg">EPG 地址（可选）</Label>
                {editing ? (
                  <Input id="sub-epg" aria-label="EPG 地址" value={form.epg} onChange={(e) => setForm({ ...form, epg: e.target.value })} />
                ) : (
                  <div className="rounded-base bg-muted px-2.5 py-1.5 text-sm text-muted-foreground">
                    {current.epg ?? "未设置"}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-player">playerType（可选）</Label>
                {editing ? (
                  <Input id="sub-player" aria-label="playerType" value={form.playerType} placeholder="如：1" onChange={(e) => setForm({ ...form, playerType: e.target.value })} />
                ) : (
                  <div className="rounded-base bg-muted px-2.5 py-1.5 text-sm text-muted-foreground">
                    {current.playerType ?? "未设置"}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-1.5 md:col-span-2">
                <Label>slug（创建后不可改）</Label>
                <code className="rounded-base bg-muted px-2.5 py-1.5 font-mono text-xs">{current.slug}</code>
              </div>
            </div>

            <section className="flex flex-col gap-2.5">
              <h3 className="text-sm font-semibold text-muted-foreground">频道组成员</h3>
              {!editing ? (
                selectedGroups.length === 0 ? (
                  <p className="text-xs text-subtle">该订阅还没有频道组</p>
                ) : (
                  <ol className="divide-y divide-border rounded-base border border-border">
                    {selectedGroups.map((g, i) => (
                      <li key={g.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                        <span className="w-5 shrink-0 text-xs tabular-nums text-subtle">{i + 1}</span>
                        <span className="font-medium">{g.name}</span>
                        {g.password && <span className="text-xs text-subtle">（含密码）</span>}
                      </li>
                    ))}
                  </ol>
                )
              ) : (
                <div className="flex flex-col gap-3">
                  <Input
                    aria-label="搜索频道组"
                    placeholder="搜索频道组…"
                    value={groupQuery}
                    onChange={(e) => setGroupQuery(e.target.value)}
                  />
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted-foreground">已选（拖拽排序）</span>
                    <SortableRows
                      items={selectedGroups}
                      getKey={(g) => String(g.id)}
                      onReorder={(from, to) => setSelectedIds(reorder(selectedIds, from, to))}
                      onRemove={(i) => setSelectedIds((prev) => prev.filter((_, idx) => idx !== i))}
                      emptyText="尚未选择频道组"
                      renderItem={(g) => <span className="text-sm font-medium">{g.name}</span>}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted-foreground">可选频道组</span>
                    <ul className="flex max-h-60 flex-col gap-0.5 overflow-auto rounded-base border border-border p-1.5">
                      {filteredGroups.filter((g) => !selectedIds.includes(g.id)).length === 0 ? (
                        <li className="py-4 text-center text-xs text-muted-foreground">没有可添加的频道组</li>
                      ) : (
                        filteredGroups
                          .filter((g) => !selectedIds.includes(g.id))
                          .map((g) => (
                            <li key={g.id} className="flex items-center gap-2.5 rounded-base px-2 py-1.5 hover:bg-muted">
                              <Checkbox
                                id={`group-option-${g.id}`}
                                checked={false}
                                onCheckedChange={(checked) => {
                                  if (checked) setSelectedIds((prev) => [...prev, g.id]);
                                }}
                                aria-label={`添加 ${g.name}`}
                              />
                              <Label htmlFor={`group-option-${g.id}`} className="cursor-pointer text-sm">
                                {g.name}
                              </Label>
                            </li>
                          ))
                      )}
                    </ul>
                  </div>
                </div>
              )}
            </section>

            {editing && (
              <div className="flex justify-end gap-2">
                <Button variant="secondary" data-testid="cancel-edit" onClick={cancelEdit}>取消</Button>
                <Button data-testid="save-subscription" onClick={() => void handleSave()}>保存</Button>
              </div>
            )}
            {formError && <p className="text-xs text-danger">{formError}</p>}
          </CardContent>
        </Card>
      ) : (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">请选择一个订阅</CardContent></Card>
      )}

      {/* 新建订阅 */}
      <Dialog open={createOpen} onOpenChange={(open) => { setCreateOpen(open); if (!open) setFormError(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>新建订阅</DialogTitle></DialogHeader>
          <form onSubmit={handleCreate} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-name">订阅名称</Label>
              <Input id="create-name" value={createForm.name} maxLength={50} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-slug">slug（创建后不可改）</Label>
              <Input id="create-slug" value={createForm.slug} placeholder="如：home-live" onChange={(e) => setCreateForm({ ...createForm, slug: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="create-epg">EPG 地址（可选）</Label>
                <Input id="create-epg" value={createForm.epg} onChange={(e) => setCreateForm({ ...createForm, epg: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="create-player">playerType（可选）</Label>
                <Input id="create-player" value={createForm.playerType} placeholder="如：1" onChange={(e) => setCreateForm({ ...createForm, playerType: e.target.value })} />
              </div>
            </div>
            {formError && <p className="text-xs text-danger">{formError}</p>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>取消</Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 查看 TXT */}
      <Dialog open={txtTarget !== null} onOpenChange={(open) => !open && setTxtTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>TXT 订阅内容：{txtTarget?.name ?? ""}</DialogTitle></DialogHeader>
          <pre className="max-h-96 overflow-auto rounded-base bg-muted p-3 font-mono text-xs whitespace-pre-wrap">{txtContent}</pre>
        </DialogContent>
      </Dialog>

      {/* 删除 */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该直播订阅？</AlertDialogTitle>
            <AlertDialogDescription>订阅地址会随即失效；频道组本身不受影响。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()}><Trash2 />确定删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}


export default function LiveSubscriptions() {
  return (
    <PageShell>
      <LiveSubscriptionsPage />
    </PageShell>
  );
}
