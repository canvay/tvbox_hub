import { PageShell } from "@/components/layout/page-shell";
import type { ColumnDef } from "@tanstack/react-table";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ConfirmDialog, notify, StateEmpty } from "@/components/common";
import { DataTableView, columnWidth, useDataTable } from "@/components/data-table";
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  GripVertical,
  ListVideo,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { LiveChannel, LiveGroup, LiveSubscription } from "@tvbox-hub/shared";
import { validateLiveSubscriptionSlug } from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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

type SubscriptionGroupRow =
  | { kind: "group"; key: string; id: number; group: LiveGroup; index: number }
  | { kind: "channel"; key: string; group: LiveGroup; channel: LiveChannel; index: number };

/** 按草稿顺序重排组内频道；草稿中不存在的频道追加到末尾 */
function withChannelOrder(group: LiveGroup, order: number[] | undefined): LiveGroup {
  if (!order?.length) return group;
  const byId = new Map(group.channels.map((channel) => [channel.id, channel] as const));
  const ordered = order.flatMap((id) => {
    const channel = byId.get(id);
    return channel ? [channel] : [];
  });
  const included = new Set(ordered.map((channel) => channel.id));
  return {
    ...group,
    channels: [...ordered, ...group.channels.filter((channel) => !included.has(channel.id))],
  };
}

/** 直播方案页：直播订阅的主从两栏管理（左列表 + 右详情/编辑） */
function LiveSubscriptionsPage({ initialId }: { initialId?: string }) {
  const [items, setItems] = useState<LiveSubscription[]>([]);
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [mode, setMode] = useState<"view" | "content" | "edit">("view");

  const [form, setForm] = useState<BasicForm>(EMPTY_FORM);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [channelOrderDrafts, setChannelOrderDrafts] = useState<Record<number, number[]>>({});
  const [channelDrag, setChannelDrag] = useState<{
    groupId: number;
    from: number;
    over: number | null;
  } | null>(null);
  const [groupDrawerOpen, setGroupDrawerOpen] = useState(false);
  const [groupDrawerQuery, setGroupDrawerQuery] = useState("");
  const [pendingGroupIds, setPendingGroupIds] = useState<number[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);
  const [selectedChannelIds, setSelectedChannelIds] = useState<Record<number, number[]>>({});
  const [memberDeleteTarget, setMemberDeleteTarget] = useState<{
    removeGroupIds: number[];
    channels: LiveChannel[];
    channelGroupIds: number[];
  } | null>(null);
  const [memberDeleting, setMemberDeleting] = useState(false);
  const [editErrors, setEditErrors] = useState<{
    name?: string;
    playerType?: string;
    form?: string;
  }>({});

  /* 频道线路抽屉：仅可从频道已有线路中增删，线路内容只读 */
  const [lineChannel, setLineChannel] = useState<LiveChannel | null>(null);
  /** 当前保留的线路在 lineChannel.urls 中的下标 */
  const [lineDraft, setLineDraft] = useState<number[]>([]);
  /** 待批量添加的剩余线路下标 */
  const [lineAddIndices, setLineAddIndices] = useState<number[]>([]);
  const [lineError, setLineError] = useState<string | null>(null);
  const [lineSaving, setLineSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<BasicForm>(EMPTY_FORM);
  const [createErrors, setCreateErrors] = useState<{
    name?: string;
    slug?: string;
    playerType?: string;
    form?: string;
  }>({});
  const [deleteTarget, setDeleteTarget] = useState<LiveSubscription | null>(null);
  /* 原文（TXT）视图内容 */
  const [txtContent, setTxtContent] = useState("");

  /* 移动端：详情面板是否覆盖到屏幕上（桌面端常显） */
  const [mobilePaneOpen, setMobilePaneOpen] = useState(false);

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
        if (initialId) {
          const initial = subBody.items.find((s) => String(s.id) === initialId);
          if (initial) return initial.id;
        }
        return (subBody.items.find(isDefault) ?? subBody.items[0])?.id ?? null;
      });
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [initialId]);

  useEffect(() => {
    void load();
  }, [load]);

  const current = items.find((s) => s.id === selectedId) ?? null;
  const editing = mode === "edit";
  const showingContent = mode === "content";

  /** 切换原文视图：进入时按当前订阅拉取 TXT */
  function toggleContent() {
    if (showingContent) {
      setMode("view");
    } else if (current) {
      setMode("content");
      void loadTxt(current);
    }
  }

  useEffect(() => {
    setMode("view");
    setEditErrors({});
    setGroupDrawerOpen(false);
    setSelectedGroupIds([]);
    setSelectedChannelIds({});
    setChannelOrderDrafts({});
    setChannelDrag(null);
    setMemberDeleteTarget(null);
    setLineChannel(null);
    setLineError(null);
  }, [selectedId]);

  const reloadGroups = useCallback(async () => {
    const res = await fetch("/api/lives");
    if (res.ok) {
      setGroups(((await res.json()) as { items: LiveGroup[] }).items);
    }
  }, []);

  function startEdit() {
    if (!current) return;
    setForm({
      name: current.name,
      slug: current.slug,
      epg: current.epg ?? "",
      playerType: current.playerType != null ? String(current.playerType) : "",
    });
    setSelectedIds(current.groups.map((g) => g.id));
    setSelectedGroupIds([]);
    setSelectedChannelIds({});
    setChannelOrderDrafts({});
    setChannelDrag(null);
    setMemberDeleteTarget(null);
    setEditErrors({});
    setMode("edit");
  }

  function openGroupDrawer() {
    setGroupDrawerQuery("");
    setPendingGroupIds([]);
    setGroupDrawerOpen(true);
  }

  function moveSelectedGroup(from: number, to: number) {
    if (from === to) return;
    setSelectedIds((prev) => {
      if (from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return next;
    });
  }

  /** 指针拖动：克隆整行做浮层跟随鼠标，松开时按落点行重排 */
  function startGroupDrag(event: ReactPointerEvent<HTMLSpanElement>, sourceIndex: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    const row = event.currentTarget.closest("[data-testid^='subscription-group-row-']");
    if (!row) return;
    const rect = row.getBoundingClientRect();
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.style.position = "fixed";
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.zIndex = "9999";
    ghost.style.pointerEvents = "none";
    ghost.style.opacity = "0.9";
    document.body.appendChild(ghost);

    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    setDragIndex(sourceIndex);
    document.body.style.userSelect = "none";

    const targetAt = (x: number, y: number): number | null => {
      const targetRow = document
        .elementFromPoint(x, y)
        ?.closest("[data-testid^='subscription-group-row-']");
      const raw = targetRow?.getAttribute("data-index");
      if (raw === null || raw === undefined) return null;
      const index = Number(raw);
      return Number.isInteger(index) ? index : null;
    };

    const handleMove = (ev: PointerEvent) => {
      ghost.style.left = `${ev.clientX - offsetX}px`;
      ghost.style.top = `${ev.clientY - offsetY}px`;
      const target = targetAt(ev.clientX, ev.clientY);
      setOverIndex(target !== null && target !== sourceIndex ? target : null);
    };
    const handleUp = (ev: PointerEvent) => {
      const target = targetAt(ev.clientX, ev.clientY);
      if (target !== null && target !== sourceIndex) moveSelectedGroup(sourceIndex, target);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      ghost.remove();
      document.body.style.userSelect = "";
      setDragIndex(null);
      setOverIndex(null);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  function moveChannelWithinGroup(groupId: number, from: number, to: number) {
    if (from === to) return;
    setChannelOrderDrafts((prev) => {
      const group = groups.find((g) => g.id === groupId);
      if (!group) return prev;
      const currentIds = withChannelOrder(group, prev[groupId]).channels.map((ch) => ch.id);
      if (from < 0 || to < 0 || from >= currentIds.length || to >= currentIds.length) return prev;
      const next = [...currentIds];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return { ...prev, [groupId]: next };
    });
  }

  /** 频道在所属组内拖拽排序（限制在同一组的频道子行之间） */
  function startChannelDrag(
    event: ReactPointerEvent<HTMLSpanElement>,
    groupId: number,
    sourceIndex: number,
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    const row = event.currentTarget.closest("[data-testid^='channel-row-']");
    if (!row) return;
    const rect = row.getBoundingClientRect();
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.style.position = "fixed";
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.zIndex = "9999";
    ghost.style.pointerEvents = "none";
    ghost.style.opacity = "0.9";
    document.body.appendChild(ghost);

    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    setChannelDrag({ groupId, from: sourceIndex, over: null });
    document.body.style.userSelect = "none";

    const targetAt = (x: number, y: number): number | null => {
      const targetRow = document.elementFromPoint(x, y)?.closest("[data-testid^='channel-row-']");
      if (!targetRow) return null;
      if (targetRow.getAttribute("data-group-id") !== String(groupId)) return null;
      const raw = targetRow.getAttribute("data-channel-index");
      if (raw === null || raw === undefined) return null;
      const index = Number(raw);
      return Number.isInteger(index) ? index : null;
    };

    const handleMove = (ev: PointerEvent) => {
      ghost.style.left = `${ev.clientX - offsetX}px`;
      ghost.style.top = `${ev.clientY - offsetY}px`;
      const target = targetAt(ev.clientX, ev.clientY);
      setChannelDrag((prev) =>
        prev ? { ...prev, over: target !== null && target !== sourceIndex ? target : null } : prev,
      );
    };
    const handleUp = (ev: PointerEvent) => {
      const target = targetAt(ev.clientX, ev.clientY);
      if (target !== null && target !== sourceIndex) {
        moveChannelWithinGroup(groupId, sourceIndex, target);
      }
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      ghost.remove();
      document.body.style.userSelect = "";
      setChannelDrag(null);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  function confirmAddGroups() {
    if (pendingGroupIds.length === 0) return;
    setSelectedIds((prev) => [...prev, ...pendingGroupIds.filter((id) => !prev.includes(id))]);
    setGroupDrawerOpen(false);
  }

  function toggleGroupSelected(groupId: number, checked: boolean) {
    setSelectedGroupIds((prev) =>
      checked
        ? prev.includes(groupId)
          ? prev
          : [...prev, groupId]
        : prev.filter((id) => id !== groupId),
    );
  }

  function toggleChannelSelected(groupId: number, channelId: number, checked: boolean) {
    setSelectedChannelIds((prev) => {
      const current = prev[groupId] ?? [];
      const next = checked
        ? current.includes(channelId)
          ? current
          : [...current, channelId]
        : current.filter((id) => id !== channelId);
      return { ...prev, [groupId]: next };
    });
  }

  async function confirmDeleteMembers() {
    if (!memberDeleteTarget) return;
    const { removeGroupIds, channels, channelGroupIds } = memberDeleteTarget;
    const ids = channels.map((channel) => channel.id);
    setMemberDeleting(true);
    try {
      let deletedCount = 0;
      if (ids.length > 0) {
        const res = await fetch("/api/lives/channels/batch/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids }),
        });
        const body = (await res.json().catch(() => ({}))) as { deleted?: number; error?: string };
        if (!res.ok) {
          notify.error(body.error ?? "删除失败");
          return;
        }
        deletedCount = body.deleted ?? ids.length;
      }
      if (removeGroupIds.length > 0) {
        setSelectedIds((prev) => prev.filter((id) => !removeGroupIds.includes(id)));
        setSelectedGroupIds((prev) => prev.filter((id) => !removeGroupIds.includes(id)));
        setChannelOrderDrafts((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const groupId of removeGroupIds) {
            if (groupId in next) {
              delete next[groupId];
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }
      setSelectedChannelIds((prev) => {
        const next = { ...prev };
        for (const groupId of [...new Set([...channelGroupIds, ...removeGroupIds])]) {
          next[groupId] = [];
        }
        return next;
      });
      if (deletedCount > 0 && removeGroupIds.length > 0) {
        notify.success(`已删除 ${deletedCount} 个频道，并移除 ${removeGroupIds.length} 个频道组`);
      } else if (deletedCount > 0) {
        notify.success(`已删除 ${deletedCount} 个频道`);
      } else if (removeGroupIds.length > 0) {
        notify.success(`已从当前订阅移除 ${removeGroupIds.length} 个频道组`);
      }
      setMemberDeleteTarget(null);
      if (deletedCount > 0) await reloadGroups();
    } finally {
      setMemberDeleting(false);
    }
  }

  function openLineDrawer(channel: LiveChannel) {
    setLineChannel(channel);
    setLineDraft(channel.urls.map((_, index) => index));
    setLineAddIndices([]);
    setLineError(null);
  }

  function toggleLineAdd(index: number, checked: boolean) {
    setLineAddIndices((prev) =>
      checked
        ? prev.includes(index)
          ? prev
          : [...prev, index]
        : prev.filter((item) => item !== index),
    );
  }

  function handleAddLine() {
    if (lineAddIndices.length === 0) return;
    setLineDraft((prev) => {
      const next = [...prev];
      for (const index of lineAddIndices) {
        if (!next.includes(index)) next.push(index);
      }
      return next;
    });
    setLineAddIndices([]);
    setLineError(null);
  }

  function handleRemoveLine(index: number) {
    setLineDraft((prev) => prev.filter((item) => item !== index));
    setLineError(null);
  }

  async function handleSaveLines() {
    if (!lineChannel || lineSaving) return;
    if (lineDraft.length === 0) {
      setLineError("至少保留一条线路");
      return;
    }
    setLineSaving(true);
    try {
      const res = await fetch(`/api/lives/channels/${lineChannel.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls: lineDraft.map((index) => lineChannel.urls[index]) }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setLineError(body.error ?? "保存线路失败");
        return;
      }
      notify.success("线路已更新");
      setLineChannel(null);
      await reloadGroups();
    } finally {
      setLineSaving(false);
    }
  }

  function cancelEdit() {
    setMode("view");
    setEditErrors({});
    setChannelOrderDrafts({});
    setChannelDrag(null);
  }

  /** 保存草稿中的频道组内顺序（仅提交有变化的组） */
  async function saveChannelOrders(): Promise<boolean> {
    for (const group of selectedGroups) {
      const draft = channelOrderDrafts[group.id];
      if (!draft) continue;
      const base = groups.find((g) => g.id === group.id);
      if (!base) continue;
      const baseIds = base.channels.map((channel) => channel.id);
      const baseIdSet = new Set(baseIds);
      const orderedIds = draft.filter((id) => baseIdSet.has(id));
      for (const id of baseIds) {
        if (!orderedIds.includes(id)) orderedIds.push(id);
      }
      if (
        orderedIds.length === baseIds.length &&
        orderedIds.every((id, index) => id === baseIds[index])
      ) {
        continue;
      }
      const res = await fetch(`/api/lives/${group.id}/channels/order`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelIds: orderedIds }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setEditErrors((prev) => ({
          ...prev,
          form: body.error ?? `保存频道组「${group.name}」的频道顺序失败`,
        }));
        return false;
      }
    }
    return true;
  }

  async function handleSave() {
    if (!current) return;
    const name = form.name.trim();
    const playerType = form.playerType.trim();
    const errors: { name?: string; playerType?: string } = {};
    if (!name) errors.name = "请输入订阅名称";
    if (playerType && !/^-?\d+$/.test(playerType)) errors.playerType = "playerType 必须是整数";
    setEditErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const baseRes = await fetch(`/api/live-subscriptions/${current.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        epg: form.epg.trim(),
        playerType: playerType ? Number(playerType) : null,
      }),
    });
    if (!baseRes.ok) {
      const body = (await baseRes.json().catch(() => ({}))) as { error?: string };
      setEditErrors({ form: body.error ?? "保存基本信息失败" });
      return;
    }
    const memberRes = await fetch(`/api/live-subscriptions/${current.id}/groups`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupIds: selectedIds }),
    });
    if (!memberRes.ok) {
      const body = (await memberRes.json().catch(() => ({}))) as { error?: string };
      setEditErrors({ form: body.error ?? "保存频道组失败" });
      return;
    }
    if (!(await saveChannelOrders())) return;
    notify.success("订阅已保存");
    setChannelOrderDrafts({});
    setMode("view");
    await load();
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const errors: { name?: string; slug?: string; playerType?: string } = {};
    const name = createForm.name.trim();
    const slug = createForm.slug.trim();
    if (!name) errors.name = "请输入订阅名称";
    const err = validateLiveSubscriptionSlug(slug);
    if (err) errors.slug = err;
    const playerType = createForm.playerType.trim();
    if (playerType && !/^-?\d+$/.test(playerType)) errors.playerType = "playerType 必须是整数";
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) return;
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
    if (!res.ok) {
      setCreateErrors({ form: body.error ?? "创建失败" });
      return;
    }
    notify.success("订阅已创建");
    setCreateOpen(false);
    setCreateForm(EMPTY_FORM);
    setCreateErrors({});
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

  async function loadTxt(sub: LiveSubscription) {
    setTxtContent("加载中…");
    const res = await fetch(address(sub));
    setTxtContent(res.ok ? await res.text() : `加载失败：HTTP ${res.status}`);
  }

  const relativeAddress = (sub: LiveSubscription) =>
    isDefault(sub) ? "/api/config/live.txt" : `/api/live/s/${sub.slug}.txt`;

  const address = (sub: LiveSubscription) => `${window.location.origin}${relativeAddress(sub)}`;

  const selectedGroups = selectedIds.flatMap((id) => {
    const g = groups.find((x) => x.id === id);
    return g ? [withChannelOrder(g, channelOrderDrafts[g.id])] : [];
  });
  const groupSearchQuery = groupDrawerQuery.trim().toLowerCase();
  const filteredGroups = groups.filter(
    (g) => !groupSearchQuery || g.name.toLowerCase().includes(groupSearchQuery),
  );

  const selectedChannelEntries = selectedGroups.flatMap((group) =>
    group.channels
      .filter((channel) => (selectedChannelIds[group.id] ?? []).includes(channel.id))
      .map((channel) => ({ group, channel })),
  );

  const groupRows: SubscriptionGroupRow[] = selectedGroups.map((g, index) => ({
    kind: "group",
    key: `group-${g.id}`,
    id: g.id,
    group: g,
    index,
  }));

  const groupColumns: ColumnDef<SubscriptionGroupRow>[] = [
    {
      id: "select",
      header: () => null,
      meta: { className: "w-14", tdClassName: "px-2" },
      cell: ({ row }) => {
        if (!editing) return null;
        if (row.original.kind === "group") {
          const g = row.original.group;
          const groupIndex = row.original.index;
          return (
            <span className="flex items-center gap-1.5">
              <span
                title="拖动调整顺序"
                aria-label={`拖动排序 ${g.name}`}
                onPointerDown={(event) => startGroupDrag(event, groupIndex)}
                className="inline-flex w-4 shrink-0 cursor-grab items-center justify-center text-subtle active:cursor-grabbing"
              >
                <GripVertical className="size-4" />
              </span>
              <Checkbox
                checked={selectedGroupIds.includes(g.id)}
                onCheckedChange={(value) => toggleGroupSelected(g.id, value === true)}
                aria-label={`选择频道组 ${g.name}`}
                data-testid={`group-checkbox-${g.id}`}
              />
            </span>
          );
        }
        const { group, channel, index: channelIndex } = row.original;
        return (
          <span className="flex items-center gap-1.5">
            <span
              title="拖动调整顺序"
              aria-label={`拖动排序 ${channel.name}`}
              onPointerDown={(event) => startChannelDrag(event, group.id, channelIndex)}
              className="inline-flex w-4 shrink-0 cursor-grab items-center justify-center text-subtle active:cursor-grabbing"
            >
              <GripVertical className="size-4" />
            </span>
            <Checkbox
              checked={(selectedChannelIds[group.id] ?? []).includes(channel.id)}
              onCheckedChange={(value) =>
                toggleChannelSelected(group.id, channel.id, value === true)
              }
              aria-label={`选择频道 ${channel.name}`}
              data-testid={`channel-checkbox-${group.id}-${channel.id}`}
            />
          </span>
        );
      },
      enableSorting: false,
      enableHiding: false,
    },
    {
      id: "name",
      accessorFn: (row) => (row.kind === "group" ? row.group.name : row.channel.name),
      header: "名称",
      meta: { label: "名称", className: columnWidth.address, tdClassName: "max-w-0 truncate" },
      cell: ({ row }) => {
        if (row.original.kind === "group") {
          const g = row.original.group;
          const expanded = row.getIsExpanded();
          return (
            <button
              type="button"
              aria-expanded={expanded}
              disabled={!row.getCanExpand()}
              aria-label={`${expanded ? "收起" : "展开"}频道组 ${g.name}`}
              data-testid={`toggle-subscription-group-${g.id}`}
              onClick={() => row.toggleExpanded()}
              className="flex min-w-0 max-w-full cursor-pointer items-center gap-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default"
            >
              <ChevronRight
                className={cn(
                  "size-4 shrink-0 text-subtle transition-transform",
                  expanded && "rotate-90",
                  !row.getCanExpand() && "opacity-40",
                )}
              />
              <span className="truncate font-medium">{g.name}</span>
              {g.password && <span className="shrink-0 text-xs text-subtle">（含密码）</span>}
            </button>
          );
        }
        return (
          <div className="flex min-w-0 items-center gap-2 pl-4 text-sm">
            <span className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{row.original.channel.name}</span>
          </div>
        );
      },
    },
    {
      id: "count",
      accessorFn: (row) =>
        row.kind === "group" ? row.group.channels.length : row.channel.urls.length,
      header: "频道数 / 线路数",
      meta: { label: "频道数 / 线路数", className: "w-36 text-right", thClassName: "text-right" },
      cell: ({ row }) => {
        if (row.original.kind === "group") {
          return (
            <span className="text-xs tabular-nums text-muted-foreground">
              {row.original.group.channels.length} 个频道
            </span>
          );
        }
        const { group, channel } = row.original;
        return (
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs font-normal tabular-nums text-muted-foreground"
            aria-label={`编辑 ${channel.name} 的线路`}
            data-testid={`edit-channel-lines-${group.id}-${channel.id}`}
            onClick={() => openLineDrawer(channel)}
          >
            {channel.urls.length} 条线路
          </Button>
        );
      },
    },
    {
      id: "actions",
      header: () => null,
      meta: { label: "操作", className: "w-14 text-right", thClassName: "text-right" },
      cell: ({ row }) => {
        if (!editing) return null;
        if (row.original.kind === "group") {
          const g = row.original.group;
          return (
            <span className="flex justify-end">
              <Button
                variant="link-danger"
                size="icon-sm"
                aria-label={`移除 ${g.name}`}
                title="移除"
                data-testid={`remove-subscription-group-${g.id}`}
                onClick={() => {
                  setSelectedIds((prev) => prev.filter((id) => id !== g.id));
                  setSelectedGroupIds((prev) => prev.filter((id) => id !== g.id));
                  setSelectedChannelIds((prev) => {
                    if (!(g.id in prev)) return prev;
                    const next = { ...prev };
                    delete next[g.id];
                    return next;
                  });
                  setChannelOrderDrafts((prev) => {
                    if (!(g.id in prev)) return prev;
                    const next = { ...prev };
                    delete next[g.id];
                    return next;
                  });
                }}
              >
                <Trash2 />
              </Button>
            </span>
          );
        }
        const { group, channel } = row.original;
        return (
          <span className="flex justify-end">
            <Button
              variant="link-danger"
              size="icon-sm"
              aria-label={`删除频道 ${channel.name}`}
              title="删除频道"
              data-testid={`delete-channel-${group.id}-${channel.id}`}
              onClick={() =>
                setMemberDeleteTarget({
                  removeGroupIds: [],
                  channels: [channel],
                  channelGroupIds: [group.id],
                })
              }
            >
              <Trash2 />
            </Button>
          </span>
        );
      },
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const visibleGroupColumns = editing
    ? groupColumns
    : groupColumns.filter((column) => column.id !== "select" && column.id !== "actions");

  const { table: groupTable } = useDataTable({
    data: groupRows,
    columns: visibleGroupColumns,
    getRowId: (row) => row.key,
    getSubRows: (row) =>
      row.kind === "group"
        ? row.group.channels.map((channel, index) => ({
            kind: "channel" as const,
            key: `channel-${row.group.id}-${channel.id}`,
            group: row.group,
            channel,
            index,
          }))
        : undefined,
    initialPageSize: Number.MAX_SAFE_INTEGER,
    enableRowSelection: false,
  });

  const groupTableRef = useRef(groupTable);
  groupTableRef.current = groupTable;
  useEffect(() => {
    groupTableRef.current.resetExpanded();
  }, [selectedId]);

  if (loading) return <Spinner text="加载直播方案…" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section className="relative flex h-full min-h-0 gap-6">
        {/* 左：订阅列表（chats 布局的侧栏列） */}
        <div className="flex w-full flex-col gap-2 sm:w-56 lg:w-72 2xl:w-80">
          <div className="flex items-center justify-between py-2">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">直播方案</h1>
              <ListVideo size={20} className="text-muted-foreground" />
            </div>
            <Button
              size="icon"
              variant="ghost"
              aria-label="新建订阅"
              className="rounded-lg"
              onClick={() => {
                setCreateForm(EMPTY_FORM);
                setCreateErrors({});
                setCreateOpen(true);
              }}
            >
              <Plus className="stroke-muted-foreground" />
            </Button>
          </div>
          <ScrollArea className="-mx-3 h-full overflow-scroll p-3">
            {items.length === 0 ? (
              <StateEmpty description="还没有直播订阅" />
            ) : (
              <ul className="divide-y divide-border">
                {items.map((sub) => (
                  <li
                    key={sub.id}
                    className={cn(
                      "group flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-2 text-start text-sm hover:bg-accent hover:text-accent-foreground",
                      sub.id === selectedId && "sm:bg-muted",
                    )}
                    onClick={() => {
                      setSelectedId(sub.id);
                      setMobilePaneOpen(true);
                    }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium">
                        {sub.name}
                        {isDefault(sub) && <Lock className="size-3.5 text-subtle" />}
                      </div>
                      <div className="truncate font-mono text-xs text-subtle">
                        {relativeAddress(sub)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      {!isDefault(sub) && (
                        <Button
                          variant="link-danger"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget(sub);
                          }}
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
          </ScrollArea>
        </div>

        {/* 右：详情 / 编辑（chats 布局的详情面板，移动端覆盖全屏） */}
        {current ? (
          <div
            className={cn(
              "absolute inset-0 start-full z-50 hidden w-full flex-1 flex-col border bg-background shadow-xs sm:static sm:z-auto sm:flex sm:rounded-md",
              mobilePaneOpen && "inset-s-0 flex",
            )}
          >
            {/* 面板顶栏：标题 + 操作（保存/取消常驻可见） */}
            <div className="flex flex-none items-center justify-between gap-2 bg-card p-4 shadow-sm sm:rounded-t-md">
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  size="icon"
                  variant="ghost"
                  className="-ms-2 sm:hidden"
                  aria-label="返回订阅列表"
                  onClick={() => setMobilePaneOpen(false)}
                >
                  <ArrowLeft />
                </Button>
                <div className="flex min-w-0 items-center gap-2 text-base font-semibold">
                  <span className="truncate">
                    {editing ? "编辑订阅" : showingContent ? "订阅原文" : "订阅详情"}：
                    {current.name}
                  </span>
                  {isDefault(current) && <Badge variant="outline">默认方案 · 地址固定</Badge>}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!editing && (
                  <Button variant="secondary" size="sm" onClick={toggleContent}>
                    {showingContent ? "返回详情" : "查看内容"}
                  </Button>
                )}
                {!editing && (
                  <Button
                    size="sm"
                    aria-label="编辑订阅"
                    data-testid="edit-subscription"
                    onClick={startEdit}
                  >
                    <Pencil />
                    编辑
                  </Button>
                )}
                {editing && (
                  <>
                    <Button variant="secondary" data-testid="cancel-edit" onClick={cancelEdit}>
                      取消
                    </Button>
                    <Button data-testid="save-subscription" onClick={() => void handleSave()}>
                      保存
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* 面板内容：滚动 */}
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {showingContent ? (
                <div className="h-full min-h-0" data-testid="subscription-txt">
                  <CodeBlock className="h-full">
                    <CodeBlockContent wrap className="min-h-0 flex-1">
                      {txtContent}
                    </CodeBlockContent>
                  </CodeBlock>
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    {editing ? (
                      <Field data-invalid={!!editErrors.name}>
                        <FieldLabel htmlFor="sub-name">订阅名称</FieldLabel>
                        <Input
                          id="sub-name"
                          value={form.name}
                          maxLength={50}
                          onChange={(e) => {
                            setForm({ ...form, name: e.target.value });
                            if (editErrors.name) {
                              setEditErrors((prev) => ({ ...prev, name: undefined }));
                            }
                          }}
                          aria-invalid={!!editErrors.name}
                          aria-describedby={editErrors.name ? "sub-name-error" : undefined}
                        />
                        {editErrors.name && (
                          <FieldError id="sub-name-error">{editErrors.name}</FieldError>
                        )}
                      </Field>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="sub-name">订阅名称</Label>
                        <div className="flex h-8 items-center rounded-base bg-muted px-2.5 text-sm">
                          {current.name}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-col gap-1.5">
                      <Label>订阅地址（复制填入 TVBox）</Label>
                      <div className="flex h-8 items-center gap-2">
                        <code className="flex h-8 min-w-0 flex-1 items-center truncate rounded-base bg-muted px-2.5 font-mono text-xs">
                          {address(current)}
                        </code>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="h-8 shrink-0"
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
                    {editing ? (
                      <Field>
                        <FieldLabel htmlFor="sub-epg">EPG 地址（可选）</FieldLabel>
                        <Input
                          id="sub-epg"
                          value={form.epg}
                          onChange={(e) => setForm({ ...form, epg: e.target.value })}
                        />
                      </Field>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="sub-epg">EPG 地址（可选）</Label>
                        <div className="flex h-8 items-center rounded-base bg-muted px-2.5 text-sm text-muted-foreground">
                          {current.epg ?? "未设置"}
                        </div>
                      </div>
                    )}
                    {editing ? (
                      <Field data-invalid={!!editErrors.playerType}>
                        <FieldLabel htmlFor="sub-player">playerType（可选）</FieldLabel>
                        <Input
                          id="sub-player"
                          value={form.playerType}
                          placeholder="如：1"
                          onChange={(e) => {
                            setForm({ ...form, playerType: e.target.value });
                            if (editErrors.playerType) {
                              setEditErrors((prev) => ({ ...prev, playerType: undefined }));
                            }
                          }}
                          aria-invalid={!!editErrors.playerType}
                          aria-describedby={editErrors.playerType ? "sub-player-error" : undefined}
                        />
                        {editErrors.playerType && (
                          <FieldError id="sub-player-error">{editErrors.playerType}</FieldError>
                        )}
                      </Field>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="sub-player">playerType（可选）</Label>
                        <div className="flex h-8 items-center rounded-base bg-muted px-2.5 text-sm text-muted-foreground">
                          {current.playerType ?? "未设置"}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-col gap-1.5 md:col-span-2">
                      <Label>slug（创建后不可改）</Label>
                      <code className="flex h-8 items-center rounded-base bg-muted px-2.5 font-mono text-xs">
                        {current.slug}
                      </code>
                    </div>
                  </div>

                  <section className="flex flex-col gap-2.5">
                    <div className="flex min-h-8 items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-muted-foreground">频道组成员</h3>
                      {editing && (
                        <Button
                          size="sm"
                          variant="secondary"
                          data-testid="add-subscription-groups"
                          onClick={openGroupDrawer}
                        >
                          <Plus />
                          添加
                        </Button>
                      )}
                    </div>
                    {selectedGroups.length === 0 ? (
                      <p className="text-xs text-subtle">该订阅还没有频道组</p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {editing &&
                          (selectedGroupIds.length > 0 || selectedChannelEntries.length > 0) && (
                            <div className="flex items-center justify-between gap-2 rounded-base border border-border bg-muted/40 px-3 py-2">
                              <span className="text-xs text-muted-foreground">
                                {selectedGroupIds.length > 0 && selectedChannelEntries.length > 0
                                  ? `已选 ${selectedGroupIds.length} 个频道组、${selectedChannelEntries.length} 个频道`
                                  : selectedGroupIds.length > 0
                                    ? `已选 ${selectedGroupIds.length} 个频道组`
                                    : `已选 ${selectedChannelEntries.length} 个频道`}
                              </span>
                              <Button
                                variant="link-danger"
                                size="sm"
                                data-testid={
                                  selectedGroupIds.length > 0 && selectedChannelEntries.length > 0
                                    ? "batch-delete-members"
                                    : selectedGroupIds.length > 0
                                      ? "batch-delete-groups"
                                      : "batch-delete-channels"
                                }
                                onClick={() =>
                                  setMemberDeleteTarget({
                                    removeGroupIds: selectedGroupIds,
                                    channels: selectedChannelEntries.map((entry) => entry.channel),
                                    channelGroupIds: [
                                      ...new Set(
                                        selectedChannelEntries.map((entry) => entry.group.id),
                                      ),
                                    ],
                                  })
                                }
                              >
                                <Trash2 />
                                批量删除
                              </Button>
                            </div>
                          )}
                        <DataTableView
                          table={groupTable}
                          showPagination={false}
                          empty={null}
                          getRowProps={(row) => {
                            if (row.original.kind === "group") {
                              const g = row.original.group;
                              return {
                                "data-testid": `subscription-group-row-${g.id}`,
                                "data-index": String(row.original.index),
                                className: cn(
                                  dragIndex === row.original.index && "opacity-60",
                                  overIndex === row.original.index &&
                                    dragIndex !== null &&
                                    dragIndex !== row.original.index &&
                                    "bg-accent",
                                ),
                              };
                            }
                            const { group, channel } = row.original;
                            const channelIndex = row.original.index;
                            return {
                              "data-testid": `channel-row-${group.id}-${channel.id}`,
                              "data-group-id": String(group.id),
                              "data-channel-index": String(channelIndex),
                              className: cn(
                                channelDrag?.groupId === group.id &&
                                  channelDrag.from === channelIndex &&
                                  "opacity-60",
                                channelDrag?.groupId === group.id &&
                                  channelDrag.over === channelIndex &&
                                  channelDrag.from !== channelIndex &&
                                  "bg-accent",
                              ),
                            };
                          }}
                        />
                      </div>
                    )}
                  </section>
                  {editing && editErrors.form && <FieldError>{editErrors.form}</FieldError>}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 start-full z-50 hidden w-full flex-1 flex-col justify-center rounded-md border bg-card shadow-xs sm:static sm:z-auto sm:flex">
            <div className="flex flex-col items-center space-y-6">
              <div className="flex size-16 items-center justify-center rounded-full border-2 border-border">
                <ListVideo className="size-8 text-muted-foreground" />
              </div>
              <div className="space-y-2 text-center">
                <h2 className="text-xl font-semibold">直播方案</h2>
                <p className="text-sm text-muted-foreground">
                  请选择一个订阅，或新建一个订阅开始组合
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 频道线路抽屉：查看/增删频道包含的线路 */}
      <Sheet
        open={lineChannel !== null}
        onOpenChange={(open) => {
          if (!open) {
            setLineChannel(null);
            setLineError(null);
          }
        }}
      >
        <SheetContent
          side="right"
          data-testid="channel-lines-drawer"
          className="flex w-full flex-col gap-0 sm:max-w-lg"
        >
          <SheetHeader className="border-b border-border">
            <SheetTitle>编辑线路</SheetTitle>
            <SheetDescription>频道：{lineChannel?.name}</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            <SortableRows
              items={lineDraft}
              getKey={(lineIndex) => String(lineIndex)}
              emptyText="暂无线路，请在下方添加。"
              onReorder={(from, to) => setLineDraft((prev) => reorder(prev, from, to))}
              onRemove={(position) => handleRemoveLine(lineDraft[position]!)}
              renderItem={(lineIndex) => {
                const line = lineChannel?.urls[lineIndex];
                if (!line) return null;
                return (
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-medium">
                      {line.name || `线路 ${lineIndex + 1}`}
                    </span>
                    <span className="font-mono text-xs break-all text-muted-foreground">
                      {line.url}
                    </span>
                  </div>
                );
              }}
            />
            {(() => {
              const remaining =
                lineChannel?.urls
                  .map((_, index) => index)
                  .filter((index) => !lineDraft.includes(index)) ?? [];
              if (remaining.length === 0) {
                return (
                  <p className="text-xs text-muted-foreground">该频道的线路已全部在列表中。</p>
                );
              }
              return (
                <div className="flex flex-col gap-2 rounded-md border border-dashed p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">添加线路</p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={lineAddIndices.length === 0}
                      onClick={handleAddLine}
                    >
                      <Plus className="size-4" />
                      添加{lineAddIndices.length > 0 ? `（${lineAddIndices.length}）` : ""}
                    </Button>
                  </div>
                  <ul className="flex max-h-48 flex-col gap-0.5 overflow-y-auto">
                    {remaining.map((index) => {
                      const line = lineChannel?.urls[index];
                      if (!line) return null;
                      const checkboxId = `line-add-option-${index}`;
                      return (
                        <li
                          key={index}
                          className="flex items-center gap-2.5 rounded-base px-1 py-1"
                        >
                          <Checkbox
                            id={checkboxId}
                            checked={lineAddIndices.includes(index)}
                            onCheckedChange={(value) => toggleLineAdd(index, value === true)}
                            aria-label={`选择线路 ${line.name || line.url}`}
                          />
                          <Label
                            htmlFor={checkboxId}
                            className="flex min-w-0 flex-1 cursor-pointer flex-col"
                          >
                            <span className="text-sm">{line.name || `线路 ${index + 1}`}</span>
                            <span className="font-mono text-xs break-all text-muted-foreground">
                              {line.url}
                            </span>
                          </Label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })()}
            {lineError && <FieldError>{lineError}</FieldError>}
          </div>
          <SheetFooter className="flex-row justify-end border-t border-border">
            <Button
              variant="secondary"
              onClick={() => {
                setLineChannel(null);
                setLineError(null);
              }}
            >
              取消
            </Button>
            <Button
              data-testid="save-channel-lines"
              disabled={lineSaving}
              onClick={() => void handleSaveLines()}
            >
              保存
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* 添加频道组抽屉 */}
      <Sheet
        open={groupDrawerOpen}
        onOpenChange={(open) => {
          setGroupDrawerOpen(open);
          if (!open) setGroupDrawerQuery("");
        }}
      >
        <SheetContent
          side="right"
          data-testid="subscription-group-drawer"
          className="flex w-full flex-col gap-0 sm:max-w-lg"
        >
          <SheetHeader className="border-b border-border">
            <SheetTitle>添加频道组</SheetTitle>
            <SheetDescription>搜索并多选要加入当前订阅的频道组。</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
            <Input
              aria-label="搜索频道组"
              placeholder="搜索频道组…"
              value={groupDrawerQuery}
              onChange={(e) => setGroupDrawerQuery(e.target.value)}
            />
            <div className="min-h-0 flex-1 overflow-y-auto rounded-base border border-border p-1.5">
              <ul className="flex flex-col gap-0.5">
                {filteredGroups.length === 0 ? (
                  <li className="py-6 text-center text-sm text-muted-foreground">
                    {groups.length === 0
                      ? "还没有频道组——请先到「频道分组」页添加"
                      : "没有匹配的频道组"}
                  </li>
                ) : (
                  filteredGroups.map((g) => {
                    const added = selectedIds.includes(g.id);
                    const checked = !added && pendingGroupIds.includes(g.id);
                    return (
                      <li
                        key={g.id}
                        className={cn(
                          "flex items-center gap-2.5 rounded-base px-2 py-1.5",
                          !added && "hover:bg-muted",
                        )}
                      >
                        <Checkbox
                          id={`subscription-group-option-${g.id}`}
                          data-testid={`subscription-group-option-${g.id}`}
                          checked={checked}
                          disabled={added}
                          onCheckedChange={(value) =>
                            setPendingGroupIds((prev) =>
                              value === true
                                ? prev.includes(g.id)
                                  ? prev
                                  : [...prev, g.id]
                                : prev.filter((id) => id !== g.id),
                            )
                          }
                          aria-label={`选择频道组 ${g.name}`}
                        />
                        <Label
                          htmlFor={`subscription-group-option-${g.id}`}
                          className={cn(
                            "flex min-w-0 flex-1 flex-col",
                            added ? "cursor-default" : "cursor-pointer",
                          )}
                        >
                          <span className="flex items-center gap-2 text-sm font-medium">
                            {g.name}
                            {added && (
                              <Badge variant="outline" className="text-xs">
                                已添加
                              </Badge>
                            )}
                          </span>
                          <span className="text-xs text-subtle">{g.channels.length} 个频道</span>
                        </Label>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </div>
          <SheetFooter className="flex-row justify-end border-t border-border">
            <Button variant="secondary" onClick={() => setGroupDrawerOpen(false)}>
              取消
            </Button>
            <Button
              data-testid="subscription-group-add-confirm"
              disabled={pendingGroupIds.length === 0}
              onClick={confirmAddGroups}
            >
              添加{pendingGroupIds.length > 0 ? `（${pendingGroupIds.length}）` : ""}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* 新建订阅 */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) setCreateErrors({});
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建订阅</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate}>
            <FieldGroup>
              <Field data-invalid={!!createErrors.name}>
                <FieldLabel htmlFor="create-name">订阅名称</FieldLabel>
                <Input
                  id="create-name"
                  value={createForm.name}
                  maxLength={50}
                  onChange={(e) => {
                    setCreateForm({ ...createForm, name: e.target.value });
                    if (createErrors.name) {
                      setCreateErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                  aria-invalid={!!createErrors.name}
                  aria-describedby={createErrors.name ? "create-name-error" : undefined}
                />
                {createErrors.name && (
                  <FieldError id="create-name-error">{createErrors.name}</FieldError>
                )}
              </Field>
              <Field data-invalid={!!createErrors.slug}>
                <FieldLabel htmlFor="create-slug">slug（创建后不可改）</FieldLabel>
                <Input
                  id="create-slug"
                  value={createForm.slug}
                  placeholder="如：home-live"
                  onChange={(e) => {
                    setCreateForm({ ...createForm, slug: e.target.value });
                    if (createErrors.slug) {
                      setCreateErrors((prev) => ({ ...prev, slug: undefined }));
                    }
                  }}
                  aria-invalid={!!createErrors.slug}
                  aria-describedby={createErrors.slug ? "create-slug-error" : undefined}
                />
                {createErrors.slug && (
                  <FieldError id="create-slug-error">{createErrors.slug}</FieldError>
                )}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor="create-epg">EPG 地址（可选）</FieldLabel>
                  <Input
                    id="create-epg"
                    value={createForm.epg}
                    onChange={(e) => setCreateForm({ ...createForm, epg: e.target.value })}
                  />
                </Field>
                <Field data-invalid={!!createErrors.playerType}>
                  <FieldLabel htmlFor="create-player">playerType（可选）</FieldLabel>
                  <Input
                    id="create-player"
                    value={createForm.playerType}
                    placeholder="如：1"
                    onChange={(e) => {
                      setCreateForm({ ...createForm, playerType: e.target.value });
                      if (createErrors.playerType) {
                        setCreateErrors((prev) => ({ ...prev, playerType: undefined }));
                      }
                    }}
                    aria-invalid={!!createErrors.playerType}
                    aria-describedby={createErrors.playerType ? "create-player-error" : undefined}
                  />
                  {createErrors.playerType && (
                    <FieldError id="create-player-error">{createErrors.playerType}</FieldError>
                  )}
                </Field>
              </div>
              {createErrors.form && <FieldError>{createErrors.form}</FieldError>}
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                  取消
                </Button>
                <Button type="submit">确定</Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除该直播订阅？"
        description="订阅地址会随即失效；频道组本身不受影响。"
        confirmLabel="确定删除"
        onConfirm={() => void handleDelete()}
      />

      {/* 删除所选：频道组从当前订阅移除；频道从频道库硬删 */}
      <ConfirmDialog
        open={memberDeleteTarget !== null}
        onOpenChange={(open) => !open && setMemberDeleteTarget(null)}
        title={
          memberDeleteTarget &&
          memberDeleteTarget.removeGroupIds.length > 0 &&
          memberDeleteTarget.channels.length > 0
            ? "批量删除选中项？"
            : memberDeleteTarget && memberDeleteTarget.removeGroupIds.length > 0
              ? "从当前订阅移除所选频道组？"
              : memberDeleteTarget && memberDeleteTarget.channels.length > 1
                ? "批量删除频道？"
                : "删除该频道？"
        }
        description={
          memberDeleteTarget && memberDeleteTarget.removeGroupIds.length > 0
            ? memberDeleteTarget.channels.length > 0
              ? `将从当前订阅移除选中的 ${memberDeleteTarget.removeGroupIds.length} 个频道组（分组与频道本身保留，保存后生效），并从频道库删除选中的 ${memberDeleteTarget.channels.length} 个频道（同步从所有频道组移除，不可恢复）。`
              : `将从当前订阅移除选中的 ${memberDeleteTarget.removeGroupIds.length} 个频道组，分组与频道本身不受影响；点击「保存」后生效。`
            : memberDeleteTarget && memberDeleteTarget.channels.length === 1
              ? `将从频道库删除「${memberDeleteTarget.channels[0]!.name}」，并同步从所有频道组中移除。此操作不可恢复。`
              : `将从频道库删除选中的 ${memberDeleteTarget?.channels.length ?? 0} 个频道，并同步从所有频道组中移除。此操作不可恢复。`
        }
        confirmLabel="删除"
        busy={memberDeleting}
        onConfirm={() => void confirmDeleteMembers()}
      />
    </div>
  );
}

export default function LiveSubscriptions({ initialId }: { initialId?: string }) {
  return (
    <PageShell fixed>
      <LiveSubscriptionsPage initialId={initialId} />
    </PageShell>
  );
}
