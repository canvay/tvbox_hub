import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { notify, PageHeader, StateEmpty, ConfirmDialog } from "@/components/common";
import { DataTableView, useDataTable, columnWidth } from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Server, Tag, Trash2, X } from "lucide-react";
import type { FlagPoolItem, Parse, PoolReference, SettingsPoolsResponse } from "@tvbox-hub/shared";
import { PARSE_TYPES, PARSE_TYPE_LABELS } from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { ExternalLink } from "@/components/external-link";

/** 左侧导航：解析接口 / 解析标记 */
export type ParsesTab = "parses" | "flags";

const TAB_ITEMS = [
  { value: "parses", label: "解析接口", icon: Server },
  { value: "flags", label: "解析标记", icon: Tag },
] as const satisfies ReadonlyArray<{ value: ParsesTab; label: string; icon: typeof Server }>;

const TYPE_OPTIONS = PARSE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${PARSE_TYPE_LABELS[t]}`,
}));

interface ParseFormState {
  name: string;
  type: string;
  url: string;
}

const EMPTY_PARSE_FORM: ParseFormState = { name: "", type: "0", url: "" };

interface FlagDeleteTarget {
  id: number;
  label: string;
  profiles: PoolReference[];
}

/** 视频解析页：解析接口 CRUD + 解析标记标签维护，两者均由接口方案勾选后进入 repo.json 输出 */
function ParsesPage({ initialTab }: { initialTab?: ParsesTab }) {
  const [tab, setTab] = useState<ParsesTab>(initialTab ?? "parses");

  // hash 与 Tab 双向同步：#/parses 默认解析接口 Tab，#/parses/flags 落解析标记 Tab
  useEffect(() => {
    const want = tab === "flags" ? "#/parses/flags" : "#/parses";
    if (window.location.hash !== want) window.history.replaceState(null, "", want);
  }, [tab]);
  // 外部路由变化（如旧链接 #/flags）→ 跟随路由切 Tab
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  /* ---------------- 解析接口 ---------------- */
  const [items, setItems] = useState<Parse[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Parse | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ParseFormState>(EMPTY_PARSE_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Parse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/parses");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Parse[] };
      setItems(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载解析接口列表失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_PARSE_FORM);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(parse: Parse) {
    setEditing(parse);
    setForm({ name: parse.name, type: String(parse.type), url: parse.url });
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError("请输入解析接口名称");
      return;
    }
    if (!form.url.trim()) {
      setFormError("请输入解析地址");
      return;
    }
    const url = editing ? `/api/parses/${editing.id}` : "/api/parses";
    const res = await fetch(url, {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name.trim(),
        type: Number(form.type),
        url: form.url.trim(),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setFormError(body.error ?? "保存失败");
      return;
    }
    notify.success(editing ? "解析接口已更新" : "解析接口已添加");
    setFormOpen(false);
    setEditing(null);
    await load();
  }

  async function handleDelete(parse: Parse) {
    const res = await fetch(`/api/parses/${parse.id}`, { method: "DELETE" });
    if (!res.ok) {
      notify.error("删除失败");
      return;
    }
    notify.success("解析接口已删除");
    await load();
  }

  const columns: ColumnDef<Parse>[] = [
    {
      accessorKey: "name",
      header: "名称",
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate" },
    },
    {
      accessorKey: "type",
      header: "类型",
      cell: ({ row }) => (
        <Badge variant="outline">
          {row.original.type} · {PARSE_TYPE_LABELS[row.original.type]}
        </Badge>
      ),
      meta: { label: "类型", className: columnWidth.compact },
    },
    {
      accessorKey: "url",
      header: "解析地址",
      cell: ({ row }) => <ExternalLink href={row.original.url} className="text-muted-foreground" />,
      meta: {
        label: "解析地址",
        className: columnWidth.address,
        tdClassName: "truncate font-mono text-xs text-muted-foreground",
      },
    },
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`编辑 ${row.original.name}`}
            title="编辑"
            onClick={() => openEdit(row.original)}
          >
            <Pencil />
          </Button>
          <Button
            variant="link-danger"
            size="icon-sm"
            aria-label={`删除 ${row.original.name}`}
            title="删除"
            onClick={() => setDeleteTarget(row.original)}
          >
            <Trash2 />
          </Button>
        </div>
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({
    data: items,
    columns,
    getRowId: (p) => String(p.id),
    initialPageSize: Number.MAX_SAFE_INTEGER,
  });

  /* ---------------- 解析标记 ---------------- */
  const [flags, setFlags] = useState<FlagPoolItem[]>([]);
  const [flagsLoading, setFlagsLoading] = useState(true);
  const [newFlag, setNewFlag] = useState("");
  const [flagBusy, setFlagBusy] = useState(false);
  const [flagDeleting, setFlagDeleting] = useState<FlagDeleteTarget | null>(null);

  const loadFlags = useCallback(async () => {
    setFlagsLoading(true);
    try {
      const res = await fetch("/api/settings-pools");
      if (res.ok) {
        const body = (await res.json()) as SettingsPoolsResponse;
        setFlags(body.flags);
      }
    } finally {
      setFlagsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFlags();
  }, [loadFlags]);

  async function handleFlagAdd(e: FormEvent) {
    e.preventDefault();
    const value = newFlag.trim();
    if (!value) return notify.error("标记值不能为空");
    if (/\s/.test(newFlag)) return notify.error("标记值不能包含空白字符");
    setFlagBusy(true);
    try {
      const res = await fetch("/api/settings-pools/flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return notify.error(body.error ?? "添加失败");
      notify.success(`已添加标记：${value}`);
      setNewFlag("");
      await loadFlags();
    } finally {
      setFlagBusy(false);
    }
  }

  async function handleFlagDelete() {
    if (!flagDeleting) return;
    setFlagBusy(true);
    try {
      const res = await fetch(`/api/settings-pools/flags/${flagDeleting.id}`, { method: "DELETE" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return notify.error(body.error ?? "删除失败");
      notify.success("已删除");
      setFlagDeleting(null);
      await loadFlags();
    } finally {
      setFlagBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="视频解析"
        description="维护解析接口与解析标记；接口方案勾选后写入 repo.json 输出。"
      />
      <Separator />
      <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:gap-12">
        <aside className="top-0 lg:sticky lg:w-1/5">
          <nav className="flex gap-1 overflow-x-auto py-1 lg:flex-col lg:overflow-visible">
            {TAB_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-current={tab === item.value ? "page" : undefined}
                  onClick={() => setTab(item.value)}
                  className={cn(
                    buttonVariants({ variant: "ghost" }),
                    "shrink-0 justify-start",
                    tab === item.value
                      ? "bg-muted hover:bg-accent"
                      : "hover:bg-accent hover:underline",
                  )}
                >
                  <Icon />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {tab === "parses" ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <h3 className="text-lg font-medium">解析接口</h3>
                  <p className="text-sm text-muted-foreground">
                    解析接口列表，方案勾选后写入 repo.json 的 parses。
                  </p>
                </div>
                <Button onClick={openCreate}>
                  <Plus />
                  添加
                </Button>
              </div>
              <Separator />
              <DataTableView
                table={table}
                loading={loading}
                showPagination={false}
                empty={<StateEmpty description="还没有解析接口——点右上角「添加」" />}
              />
            </>
          ) : (
            <>
              <div className="flex flex-col gap-0.5">
                <h3 className="text-lg font-medium">解析标记</h3>
                <p className="text-sm text-muted-foreground">
                  方案可按需勾选的标记标签；删除被引用的标记后，相关方案将不再包含它。
                </p>
              </div>
              <Separator />
              {flagsLoading ? (
                <Spinner text="加载解析标记…" />
              ) : (
                <>
                  <form
                    onSubmit={(e) => void handleFlagAdd(e)}
                    className="flex max-w-sm items-center gap-2"
                  >
                    <Input
                      id="flag-add-input"
                      aria-label="新增标记"
                      placeholder="输入标记值，回车添加"
                      value={newFlag}
                      onChange={(e) => setNewFlag(e.target.value)}
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      disabled={flagBusy || !newFlag.trim()}
                    >
                      <Plus />
                      新增标记
                    </Button>
                  </form>
                  <div className="flex min-h-20 flex-wrap items-start gap-2 rounded-base border border-border p-3">
                    {flags.length === 0 ? (
                      <span className="text-sm text-subtle">
                        还没有解析标记，添加一个后方案编辑器即可勾选
                      </span>
                    ) : (
                      flags.map((flag) => (
                        <span
                          key={flag.id}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-muted py-0.5 pr-1 pl-2 text-xs font-medium"
                        >
                          <span className="font-mono">{flag.value}</span>
                          <button
                            type="button"
                            aria-label={`删除标记 ${flag.value}`}
                            title="删除"
                            disabled={flagBusy}
                            onClick={() =>
                              setFlagDeleting({
                                id: flag.id,
                                label: flag.value,
                                profiles: flag.profiles,
                              })
                            }
                            className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted-foreground/15 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* 解析接口新增 / 编辑弹窗 */}
      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑解析接口" : "添加解析接口"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-name">名称</Label>
              <Input
                id="parse-name"
                placeholder="如：Json并发"
                maxLength={50}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-type">类型</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger id="parse-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-url">解析地址</Label>
              <Input
                id="parse-url"
                placeholder="http(s) 地址；聚合解析可填 Serial / Demo"
                maxLength={200}
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
              {formError && <p className="text-xs text-danger">{formError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                取消
              </Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 解析接口删除确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除该解析接口？"
        description={`删除后${deleteTarget ? `「${deleteTarget.name}」` : ""}将从所有方案成员中移除。`}
        onConfirm={() => {
          if (deleteTarget) void handleDelete(deleteTarget);
        }}
      />

      {/* 解析标记删除确认（含引用提示） */}
      <ConfirmDialog
        open={flagDeleting !== null}
        onOpenChange={(open) => !open && setFlagDeleting(null)}
        title={<>确认删除「{flagDeleting?.label}」？</>}
        description={
          <>
            {flagDeleting && flagDeleting.profiles.length > 0 && (
              <span className="block text-warning">
                它正被 {flagDeleting.profiles.map((p) => p.name).join("、")} 引用。
              </span>
            )}
            删除后，引用它的方案将不再包含该标记。
          </>
        }
        busy={flagBusy}
        onConfirm={() => void handleFlagDelete()}
      />
    </div>
  );
}

export default function Parses({ initialTab }: { initialTab?: ParsesTab }) {
  return (
    <PageShell>
      <ParsesPage initialTab={initialTab} />
    </PageShell>
  );
}
