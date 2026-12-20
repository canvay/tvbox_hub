import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { notify, PageHeader, StateEmpty, StateLoading, ConfirmDialog } from "@/components/common";
import { ArrowLeft, Pencil, Plus, Search, Trash2, UserPlus } from "lucide-react";
import type { LiveChannel, LiveGroup } from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

type ChannelLite = LiveChannel & { groupIds: number[] };

/**
 * 频道组详情页：查看态只读展示组信息与组内频道；编辑态可改组名密码、
 * 从频道库搜索添加频道到本组、以及把频道移出本组（不删频道本身）。
 */
function LiveGroupDetailPage({
  id,
  mode,
  onTitleChange,
}: {
  id: string;
  mode: "view" | "edit";
  onTitleChange: (title: string | null) => void;
}) {
  const [group, setGroup] = useState<LiveGroup | null>(null);
  const [library, setLibrary] = useState<ChannelLite[]>([]);
  const [loading, setLoading] = useState(true);

  /* 组信息编辑 */
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [groupError, setGroupError] = useState<string | null>(null);
  const [savingGroup, setSavingGroup] = useState(false);

  /* 移出本组确认 */
  const [removeTarget, setRemoveTarget] = useState<ChannelLite | null>(null);

  /* 频道库搜索添加 */
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addSelected, setAddSelected] = useState<number[]>([]);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [groupRes, libRes] = await Promise.all([
        fetch("/api/lives"),
        fetch("/api/lives/channels"),
      ]);
      if (!groupRes.ok) throw new Error(`加载频道组失败（HTTP ${groupRes.status}）`);
      const groups = ((await groupRes.json()) as { items: LiveGroup[] }).items;
      const found = groups.find((g) => String(g.id) === id) ?? null;
      setGroup(found);
      if (found) {
        setName(found.name);
        setPassword(found.password ?? "");
      }
      if (libRes.ok) {
        setLibrary(((await libRes.json()) as { items: ChannelLite[] }).items);
      }
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // 路由切换（查看/编辑态互切会清空面包屑标题）后恢复组名
  useEffect(() => {
    onTitleChange(group?.name ?? null);
  }, [group?.name, onTitleChange, mode]);

  const isEdit = mode === "edit";
  const detailHash = `#/liveGroups/${id}`;

  async function handleSaveGroup(e: FormEvent) {
    e.preventDefault();
    if (!group) return;
    if (!name.trim()) return setGroupError("请输入分组名称");
    setSavingGroup(true);
    try {
      const res = await fetch(`/api/lives/${group.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), password: password.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setGroupError(body.error ?? "保存失败");
      notify.success("分组已更新");
      setGroupError(null);
      await load();
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleRemoveFromGroup() {
    if (!group || !removeTarget) return;
    const next = removeTarget.groupIds.filter((gid) => gid !== group.id);
    const res = await fetch(`/api/lives/channels/${removeTarget.id}/groups`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupIds: next }),
    });
    if (!res.ok) return notify.error("移出失败");
    notify.success(`「${removeTarget.name}」已从本组移出`);
    setRemoveTarget(null);
    await load();
  }

  const candidates = library.filter((ch) => !ch.groupIds.includes(group?.id ?? -1));
  const filteredCandidates = candidates.filter((ch) =>
    ch.name.toLowerCase().includes(addQuery.trim().toLowerCase()),
  );

  function openAdd() {
    setAddSelected([]);
    setAddQuery("");
    setAddOpen(true);
  }

  async function handleAdd() {
    if (!group || addSelected.length === 0) return;
    setAdding(true);
    try {
      for (const channelId of addSelected) {
        const ch = library.find((c) => c.id === channelId);
        const next = [...new Set([...(ch?.groupIds ?? []), group.id])];
        const res = await fetch(`/api/lives/channels/${channelId}/groups`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groupIds: next }),
        });
        if (!res.ok) return notify.error("加入失败，请重试");
      }
      notify.success(`已加入 ${addSelected.length} 个频道`);
      setAddOpen(false);
      await load();
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title={`频道组：${group?.name ?? "加载中"}`}
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                window.location.hash = "#/liveGroups";
              }}
            >
              <ArrowLeft />
              返回
            </Button>
            <Badge variant={isEdit ? "warning" : "outline"}>{isEdit ? "编辑态" : "查看态"}</Badge>
            {isEdit ? (
              <Button
                variant="secondary"
                onClick={() => {
                  window.location.hash = detailHash;
                }}
              >
                完成查看
              </Button>
            ) : (
              <Button
                onClick={() => {
                  window.location.hash = `${detailHash}/edit`;
                }}
              >
                <Pencil />
                编辑
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-col gap-5">
        {loading ? (
          <StateLoading />
        ) : !group ? (
          <StateEmpty description="频道组不存在或已被删除。" />
        ) : (
          <>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">组信息</h2>
              {isEdit ? (
                <form
                  onSubmit={handleSaveGroup}
                  className="flex flex-col gap-3 rounded-base border border-border p-3"
                >
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="detail-group-name">分组名称</Label>
                    <Input
                      id="detail-group-name"
                      maxLength={50}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="detail-group-password">分组密码（可选，留空则取消密码）</Label>
                    <Input
                      id="detail-group-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  {groupError && <p className="text-xs text-danger">{groupError}</p>}
                  <div>
                    <Button type="submit" disabled={savingGroup}>
                      保存组信息
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-base border border-border px-3 py-2 text-sm">
                  <span className="text-muted-foreground">
                    名称：<span className="font-medium text-foreground">{group.name}</span>
                  </span>
                  <span className="text-muted-foreground">
                    密码：
                    {group.password ? <Badge variant="warning">有密码</Badge> : <span>无</span>}
                  </span>
                </div>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  组内频道{" "}
                  <span className="font-normal tabular-nums text-muted-foreground">
                    {group.channels.length} 个
                  </span>
                </h2>
                {isEdit && (
                  <Button size="sm" onClick={openAdd}>
                    <UserPlus />
                    添加
                  </Button>
                )}
              </div>
              {isEdit && (
                <Alert variant="info">
                  <AlertDescription>
                    "移出本组"仅取消该频道与本组的归属，频道本身与其他组的归属保留；硬删除请到「直播频道」页。
                  </AlertDescription>
                </Alert>
              )}
              <div className="flex flex-col gap-2">
                {group.channels.length === 0 ? (
                  <StateEmpty description="该组还没有频道。" />
                ) : (
                  group.channels.map((ch) => {
                    const lite = library.find((c) => c.id === ch.id) ?? {
                      ...ch,
                      groupIds: [group.id],
                    };
                    return (
                      <div
                        key={ch.id}
                        className="flex items-center gap-2 rounded-base border border-border bg-muted px-3 py-2 text-sm"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium">{ch.name}</span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {ch.urls.length} 路
                        </span>
                        {isEdit && (
                          <Button
                            variant="link-danger"
                            size="sm"
                            title="移出本组"
                            aria-label={`移出本组 ${ch.name}`}
                            onClick={() => setRemoveTarget(lite)}
                          >
                            <Trash2 />
                            移出本组
                          </Button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </>
        )}

        {/* 移出本组确认 */}
        <ConfirmDialog
          open={removeTarget !== null}
          onOpenChange={(open) => !open && setRemoveTarget(null)}
          title="移出本组？"
          description={`将「${removeTarget?.name ?? ""}」从「${group?.name ?? ""}」移出。频道本身与其他组的归属保留。`}
          confirmLabel="移出"
          onConfirm={() => void handleRemoveFromGroup()}
        />

        {/* 频道库搜索添加 */}
        <Dialog open={addOpen} onOpenChange={(open) => !open && setAddOpen(false)}>
          <DialogContent className="w-[min(92vw,40rem)]">
            <DialogHeader>
              <DialogTitle>从频道库添加到「{group?.name ?? ""}」</DialogTitle>
            </DialogHeader>
            <p className="text-xs text-muted-foreground">
              全库频道（含尚未归属任何组的频道）。选中的频道会在保留原归属的基础上追加本组。
            </p>
            <div className="flex items-center gap-2">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <Input
                aria-label="搜索频道库"
                placeholder="按频道名称搜索…"
                value={addQuery}
                onChange={(e) => setAddQuery(e.target.value)}
              />
            </div>
            <ul className="flex max-h-80 flex-col gap-0.5 overflow-auto rounded-base border border-border p-1.5">
              {filteredCandidates.length === 0 ? (
                <li className="py-6 text-center text-sm text-muted-foreground">没有可添加的频道</li>
              ) : (
                filteredCandidates.map((ch) => (
                  <li
                    key={ch.id}
                    className="flex items-center gap-2.5 rounded-base px-2 py-1.5 hover:bg-muted"
                  >
                    <Checkbox
                      id={`lib-channel-${ch.id}`}
                      checked={addSelected.includes(ch.id)}
                      onCheckedChange={(checked) =>
                        setAddSelected((prev) =>
                          checked ? [...prev, ch.id] : prev.filter((cid) => cid !== ch.id),
                        )
                      }
                      aria-label={`添加 ${ch.name}`}
                    />
                    <Label
                      htmlFor={`lib-channel-${ch.id}`}
                      className="flex min-w-0 flex-1 cursor-pointer flex-col"
                    >
                      <span className="text-sm font-medium">{ch.name}</span>
                      <span className="text-xs text-subtle">
                        当前 {ch.groupIds.length} 个组 · {ch.urls.length} 路
                        {ch.groupIds.length === 0 ? " · 未分组" : ""}
                      </span>
                    </Label>
                  </li>
                ))
              )}
            </ul>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setAddOpen(false)}>
                取消
              </Button>
              <Button
                onClick={() => void handleAdd()}
                disabled={adding || addSelected.length === 0}
              >
                <Plus />
                添加
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

export default function LiveGroupDetail(props: ComponentProps<typeof LiveGroupDetailPage>) {
  return (
    <PageShell>
      <LiveGroupDetailPage {...props} />
    </PageShell>
  );
}
