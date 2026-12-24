import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import type {
  ListingStatus,
  LiveLine,
  LiveSubscription,
  ProfileLiveMember,
} from "@tvbox-hub/shared";
import { NameCell, StateEmpty } from "@/components/common";
import { DataTableView, columnWidth, useDataTable } from "@/components/data-table";
import { Section } from "@/components/profile-editor/section";
import { reorder } from "@/components/sortable-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export interface LiveGroupLite {
  id: number;
  name: string;
  listingStatus: ListingStatus;
  channels: Array<{
    id: number;
    name: string;
    urls: LiveLine[];
    listingStatus: ListingStatus;
  }>;
}

export interface ExternalLiveSourceLite {
  id: number;
  name: string;
  url: string;
}

type LiveKind = ProfileLiveMember["kind"];

const KIND_LABELS: Record<LiveKind, string> = {
  group: "频道组",
  external: "外部直播源",
  subscription: "直播方案",
};

interface LiveEditRow {
  key: string;
  index: number;
  member: ProfileLiveMember;
  name: string;
  kindLabel: string;
  address: string;
}

interface LiveDrawerOption {
  value: number;
  label: string;
  sub: string;
  reason?: "频道组未上架" | "无已上架频道";
}

/** 方案「直播频道」编辑表格：拖拽排序、逐行移除，合并为一个添加抽屉 */
export function LiveMembersEditor({
  liveMembers,
  liveGroups,
  externalLiveSources,
  subscriptions,
  onChange,
}: {
  liveMembers: ProfileLiveMember[];
  liveGroups: LiveGroupLite[];
  externalLiveSources: ExternalLiveSourceLite[];
  subscriptions: LiveSubscription[];
  onChange: (next: ProfileLiveMember[]) => void;
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerKind, setDrawerKind] = useState<LiveKind>("group");
  const [drawerQuery, setDrawerQuery] = useState("");
  const [pending, setPending] = useState<ProfileLiveMember[]>([]);

  const liveGroupById = useMemo(
    () => new Map(liveGroups.map((g) => [g.id, g] as const)),
    [liveGroups],
  );
  const externalById = useMemo(
    () => new Map(externalLiveSources.map((s) => [s.id, s] as const)),
    [externalLiveSources],
  );
  const subscriptionById = useMemo(
    () => new Map(subscriptions.map((s) => [s.id, s] as const)),
    [subscriptions],
  );

  const rows: LiveEditRow[] = useMemo(
    () =>
      liveMembers.map((member, index) => {
        if (member.kind === "group") {
          const group = liveGroupById.get(member.id);
          return {
            key: `group-${member.id}`,
            index,
            member,
            name: group?.name ?? `频道组 #${member.id}（已删除）`,
            kindLabel: "频道组",
            address: group ? `${group.channels.length} 个频道` : "—",
          };
        }
        if (member.kind === "external") {
          const source = externalById.get(member.id);
          return {
            key: `external-${member.id}`,
            index,
            member,
            name: source?.name ?? `外部直播源 #${member.id}（已删除）`,
            kindLabel: "外部订阅",
            address: source?.url ?? "—",
          };
        }
        const subscription = subscriptionById.get(member.id);
        return {
          key: `subscription-${member.id}`,
          index,
          member,
          name: subscription?.name ?? `直播方案 #${member.id}（已删除）`,
          kindLabel: "内部订阅",
          address: subscription ? `/api/live/s/${subscription.slug}.txt` : "—",
        };
      }),
    [liveMembers, liveGroupById, externalById, subscriptionById],
  );

  const optionsByKind: Record<LiveKind, LiveDrawerOption[]> = useMemo(
    () => ({
      group: liveGroups.map((group) => {
        const hasListedChannel = group.channels.some((c) => c.listingStatus === "listed");
        const reason =
          group.listingStatus !== "listed"
            ? "频道组未上架"
            : !hasListedChannel
              ? "无已上架频道"
              : undefined;
        return {
          value: group.id,
          label: group.name,
          sub: `${group.channels.length} 个频道`,
          reason,
        };
      }),
      external: externalLiveSources.map((source) => ({
        value: source.id,
        label: source.name,
        sub: source.url,
      })),
      subscription: subscriptions.map((subscription) => ({
        value: subscription.id,
        label: subscription.name,
        sub: `/api/live/s/${subscription.slug}.txt`,
      })),
    }),
    [liveGroups, externalLiveSources, subscriptions],
  );

  function openDrawer() {
    setDrawerKind("group");
    setDrawerQuery("");
    setPending([]);
    setDrawerOpen(true);
  }

  function isMember(kind: LiveKind, id: number): boolean {
    return liveMembers.some((member) => member.kind === kind && member.id === id);
  }

  function isPending(kind: LiveKind, id: number): boolean {
    return pending.some((member) => member.kind === kind && member.id === id);
  }

  function setPendingChecked(kind: LiveKind, id: number, checked: boolean) {
    if (checked && optionsByKind[kind].find((o) => o.value === id)?.reason) return;
    setPending((prev) => {
      const exists = prev.some((member) => member.kind === kind && member.id === id);
      if (checked && !exists) {
        return [
          ...prev,
          { kind, id, ...(kind === "subscription" ? { form: "external" as const } : {}) },
        ];
      }
      if (!checked && exists) {
        return prev.filter((member) => !(member.kind === kind && member.id === id));
      }
      return prev;
    });
  }

  function confirmAdd() {
    if (pending.length === 0) return;
    onChange([...liveMembers, ...pending]);
    setDrawerOpen(false);
  }

  /** 指针拖动：克隆整行做绝对定位浮层跟随鼠标，松开时按 elementFromPoint 找目标行重排 */
  function startLiveDrag(event: ReactPointerEvent<HTMLSpanElement>, sourceIndex: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    const row = event.currentTarget.closest("[data-testid^='live-row-']");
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
      const targetRow = document.elementFromPoint(x, y)?.closest("[data-testid^='live-row-']");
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
      if (target !== null && target !== sourceIndex) {
        onChange(reorder(liveMembers, sourceIndex, target));
      }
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

  const columns: ColumnDef<LiveEditRow>[] = [
    {
      id: "drag",
      header: () => null,
      meta: { className: "w-8", tdClassName: "px-2" },
      cell: ({ row }) => (
        <span
          title="拖拽排序"
          aria-label="拖拽排序"
          onPointerDown={(event) => startLiveDrag(event, row.original.index)}
          className="inline-flex cursor-grab text-subtle active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </span>
      ),
      enableSorting: false,
      enableHiding: false,
    },
    {
      id: "name",
      accessorFn: (row) => row.name,
      header: "名称",
      cell: ({ row }) => <NameCell name={row.original.name} className="font-medium" />,
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate" },
    },
    {
      id: "kind",
      accessorFn: (row) => row.kindLabel,
      header: "类型",
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">{row.original.kindLabel}</span>
      ),
      meta: { label: "类型", className: "w-28" },
    },
    {
      id: "address",
      accessorFn: (row) => row.address,
      header: "地址",
      cell: ({ row }) => <span className="block truncate">{row.original.address}</span>,
      meta: {
        label: "地址",
        className: columnWidth.address,
        tdClassName: "max-w-0 truncate font-mono text-xs text-muted-foreground",
      },
    },
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => (
        <Button
          variant="link-danger"
          size="icon-sm"
          aria-label={`移除 ${row.original.name}`}
          title="移除"
          data-testid={`live-member-remove-${row.original.member.kind}-${row.original.member.id}`}
          onClick={() => onChange(liveMembers.filter((_, index) => index !== row.original.index))}
        >
          <Trash2 />
        </Button>
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({
    data: rows,
    columns,
    getRowId: (row) => row.key,
    initialPageSize: Number.MAX_SAFE_INTEGER,
    enableRowSelection: false,
  });

  useEffect(() => {
    if (!drawerOpen) setDrawerQuery("");
  }, [drawerOpen]);

  const query = drawerQuery.trim().toLowerCase();
  const filteredOptions = useMemo(() => {
    const result: Record<LiveKind, LiveDrawerOption[]> = {
      group: [],
      external: [],
      subscription: [],
    };
    for (const kind of Object.keys(optionsByKind) as LiveKind[]) {
      result[kind] = optionsByKind[kind].filter(
        (option) =>
          !query ||
          option.label.toLowerCase().includes(query) ||
          option.sub.toLowerCase().includes(query),
      );
    }
    return result;
  }, [optionsByKind, query]);

  function renderOptionList(kind: LiveKind) {
    const list = filteredOptions[kind];
    if (list.length === 0) {
      return (
        <div className="rounded-base border border-border p-1.5">
          <StateEmpty
            compact
            description={
              optionsByKind[kind].length === 0
                ? `还没有${KIND_LABELS[kind]}——请先到对应管理页添加`
                : "没有匹配的选项"
            }
          />
        </div>
      );
    }
    return (
      <div className="min-h-0 flex-1 overflow-y-auto rounded-base border border-border p-1.5">
        <ul className="flex flex-col gap-0.5">
          {list.map((option) => {
            const added = isMember(kind, option.value);
            const disabled = added || option.reason !== undefined;
            const checked = !disabled && isPending(kind, option.value);
            return (
              <li
                key={option.value}
                className={cn(
                  "flex items-center gap-2.5 rounded-base px-2 py-1.5",
                  !disabled && "hover:bg-muted",
                )}
              >
                <Checkbox
                  id={`live-drawer-${kind}-${option.value}`}
                  data-testid={`live-option-${kind}-${option.value}`}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={(value) => setPendingChecked(kind, option.value, value === true)}
                  aria-label={`选择 ${option.label}`}
                />
                <Label
                  htmlFor={`live-drawer-${kind}-${option.value}`}
                  className={cn(
                    "flex min-w-0 flex-1 flex-col",
                    disabled ? "cursor-default" : "cursor-pointer",
                  )}
                >
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {option.label}
                    {added && (
                      <Badge variant="outline" className="text-xs">
                        已添加
                      </Badge>
                    )}
                    {!added && option.reason && (
                      <Badge
                        variant="outline"
                        className="text-xs"
                        data-testid={`live-option-reason-${kind}-${option.value}`}
                      >
                        {option.reason}
                      </Badge>
                    )}
                  </span>
                  <span className="truncate font-mono text-xs text-subtle">{option.sub}</span>
                </Label>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <Section
      title="直播成员"
      action={
        <Button size="sm" variant="secondary" data-testid="add-live-member" onClick={openDrawer}>
          <Plus />
          添加
        </Button>
      }
    >
      <div data-testid="live-members-list">
        <DataTableView
          table={table}
          showPagination={false}
          empty={
            <StateEmpty
              compact
              description="尚未添加直播成员——点右上角「添加」选择频道组、外部直播源或直播方案"
            />
          }
          getRowProps={(row) => ({
            "data-testid": `live-row-${row.original.key}`,
            "data-index": String(row.original.index),
            className: cn(
              dragIndex === row.original.index && "opacity-60",
              overIndex === row.original.index &&
                dragIndex !== null &&
                dragIndex !== row.original.index &&
                "bg-accent",
            ),
          })}
        />
      </div>

      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent
          side="right"
          data-testid="live-add-drawer"
          className="flex w-full flex-col gap-0 sm:max-w-lg"
        >
          <SheetHeader className="border-b border-border">
            <SheetTitle>添加直播成员</SheetTitle>
            <SheetDescription>
              先选择类型，再从对应资源库中搜索并多选要加入方案的项目。
            </SheetDescription>
          </SheetHeader>
          <Tabs
            value={drawerKind}
            onValueChange={(value) => setDrawerKind(value as LiveKind)}
            className="flex min-h-0 flex-1 flex-col gap-3 p-4"
          >
            <TabsList className="w-full">
              {(Object.keys(KIND_LABELS) as LiveKind[]).map((kind) => (
                <TabsTrigger key={kind} value={kind} className="flex-1">
                  {KIND_LABELS[kind]}
                </TabsTrigger>
              ))}
            </TabsList>
            <Input
              aria-label="搜索直播资源"
              placeholder="搜索名称或地址…"
              value={drawerQuery}
              onChange={(event) => setDrawerQuery(event.target.value)}
            />
            {(Object.keys(KIND_LABELS) as LiveKind[]).map((kind) => (
              <TabsContent
                key={kind}
                value={kind}
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                {renderOptionList(kind)}
              </TabsContent>
            ))}
          </Tabs>
          <SheetFooter className="flex-row justify-end border-t border-border">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              取消
            </Button>
            <Button
              data-testid="live-add-confirm"
              disabled={pending.length === 0}
              onClick={confirmAdd}
            >
              添加{pending.length > 0 ? `（${pending.length}）` : ""}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </Section>
  );
}
