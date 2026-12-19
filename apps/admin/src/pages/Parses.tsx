import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  notify,
  PageHeader,
  StateEmpty,
  ConfirmDialog,
} from "@/components/common";
import {
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type {
  FlagPoolItem,
  Parse,
  ParseType,
  PoolReference,
  SettingsPoolsResponse,
} from "@tvbox-hub/shared";
import { PARSE_TYPES, PARSE_TYPE_LABELS } from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ExternalLink } from "@/components/external-link";

/** 页内 Tab：解析器列表 / Flags 资源池（原独立 Flags 页已并入本页） */
export type ParsesTab = "parsers" | "flags";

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

/** flag 新增/编辑弹窗：null 为关闭，编辑态额外带条目 id */
type FlagFormState = { mode: "add" | "edit"; id?: number; value: string };

interface FlagDeleteTarget {
  id: number;
  label: string;
  profiles: PoolReference[];
}

/** 视频解析页：解析器 CRUD + Flags 资源池维护，两者均由接口方案勾选后进入 repo.json 输出 */
function ParsesPage({ initialTab }: { initialTab?: ParsesTab }) {
  const [tab, setTab] = useState<ParsesTab>(initialTab ?? "parsers");

  // hash 与 Tab 双向同步：#/parses 默认解析器 Tab，#/parses/flags 落 Flags Tab
  useEffect(() => {
    const want = tab === "flags" ? "#/parses/flags" : "#/parses";
    if (window.location.hash !== want) window.history.replaceState(null, "", want);
  }, [tab]);
  // 外部路由变化（如旧链接 #/flags）→ 跟随路由切 Tab
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  /* ---------------- 解析器 ---------------- */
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
      notify.error(err instanceof Error ? err.message : "加载解析器列表失败");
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
      setFormError("请输入解析器名称");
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
      body: JSON.stringify({ name: form.name.trim(), type: Number(form.type), url: form.url.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setFormError(body.error ?? "保存失败");
      return;
    }
    notify.success(editing ? "解析器已更新" : "解析器已添加");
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
    notify.success("解析器已删除");
    await load();
  }

  const columns: ColumnDef<Parse>[] = [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="名称" />,
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      meta: { label: "名称" },
    },
    {
      accessorKey: "type",
      header: ({ column }) => <DataTableColumnHeader column={column} title="类型" />,
      cell: ({ row }) => (
        <Badge variant="outline">
          {row.original.type} · {PARSE_TYPE_LABELS[row.original.type]}
        </Badge>
      ),
      meta: { label: "类型" },
    },
    {
      accessorKey: "url",
      header: "解析地址",
      cell: ({ row }) => <ExternalLink href={row.original.url} className="text-muted-foreground" />,
      meta: { label: "解析地址", tdClassName: "max-w-80 truncate font-mono text-xs text-muted-foreground" },
    },
    {
      id: "actions",
      header: "操作",
      cell: ({ row }) => (
        <DataTableRowActions
          label={`操作 ${row.original.name}`}
          actions={[
            { label: "编辑", icon: Pencil, onSelect: () => openEdit(row.original) },
            {
              label: "删除",
              icon: Trash2,
              destructive: true,
              onSelect: () => setDeleteTarget(row.original),
            },
          ]}
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({ data: items, columns, getRowId: (p) => String(p.id) });

  /* ---------------- Flags 资源池 ---------------- */
  const [flags, setFlags] = useState<FlagPoolItem[]>([]);
  const [flagsLoading, setFlagsLoading] = useState(true);
  const [flagForm, setFlagForm] = useState<FlagFormState | null>(null);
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

  function openFlagCreate() {
    setFlagForm({ mode: "add", value: "" });
  }

  async function handleFlagSave(e: FormEvent) {
    e.preventDefault();
    if (!flagForm) return;
    const value = flagForm.value.trim();
    if (!value) return notify.error("flag 值不能为空");
    if (/\s/.test(flagForm.value)) return notify.error("flag 值不能包含空白字符");
    const isEdit = flagForm.mode === "edit";
    setFlagBusy(true);
    try {
      const res = await fetch(`/api/settings-pools/flags${isEdit ? `/${flagForm.id}` : ""}`, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return notify.error(body.error ?? (isEdit ? "保存失败" : "添加失败"));
      notify.success(isEdit ? "已保存" : `已添加 flag：${value}`);
      setFlagForm(null);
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
        description="维护解析器与 flag 资源池；接口方案勾选后写入 repo.json 输出。"
        actions={
          <Button onClick={tab === "parsers" ? openCreate : openFlagCreate}>
            <Plus />
            添加
          </Button>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as ParsesTab)} className="flex-1">
        <TabsList>
          <TabsTrigger value="parsers">解析器</TabsTrigger>
          <TabsTrigger value="flags">Flags</TabsTrigger>
        </TabsList>

        <TabsContent value="parsers" className="flex flex-col">
          <DataTableView
            table={table}
            loading={loading}
            toolbar={<DataTableToolbar table={table} />}
            empty={<StateEmpty description="还没有解析器——点右上角「添加」" />}
          />
        </TabsContent>

        <TabsContent value="flags" className="flex flex-col">
          {flagsLoading ? (
            <Spinner text="加载 Flags…" />
          ) : flags.length === 0 ? (
            <StateEmpty description="还没有 flag，添加一个后方案编辑器即可勾选" />
          ) : (
            <ul className="flex max-w-3xl flex-col divide-y divide-border rounded-base border border-border">
              {flags.map((flag) => (
                <li key={flag.id} className="flex items-start gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1 font-mono text-sm">{flag.value}</div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`编辑 flag ${flag.value}`}
                    title="编辑"
                    onClick={() => setFlagForm({ mode: "edit", id: flag.id, value: flag.value })}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="link-danger"
                    size="icon"
                    aria-label={`删除 flag ${flag.value}`}
                    title="删除"
                    onClick={() =>
                      setFlagDeleting({ id: flag.id, label: flag.value, profiles: flag.profiles })
                    }
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>

      {/* 解析器新增 / 编辑弹窗 */}
      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑解析器" : "添加解析器"}</DialogTitle>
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

      {/* 解析器删除确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除该解析器？"
        description={`删除后${deleteTarget ? `「${deleteTarget.name}」` : ""}将从所有方案成员中移除。`}
        onConfirm={() => {
          if (deleteTarget) void handleDelete(deleteTarget);
        }}
      />

      {/* flag 新增 / 编辑弹窗 */}
      <Dialog open={flagForm !== null} onOpenChange={(open) => !open && setFlagForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{flagForm?.mode === "edit" ? "编辑 flag" : "新增 flag"}</DialogTitle>
          </DialogHeader>
          {flagForm && (
            <form onSubmit={(e) => void handleFlagSave(e)} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="flag-form-value">
                  {flagForm.mode === "add" ? "新增 flag" : "flag 值"}
                </Label>
                <Input
                  id="flag-form-value"
                  placeholder={flagForm.mode === "add" ? "新 flag 值，如 youku" : undefined}
                  value={flagForm.value}
                  onChange={(e) => setFlagForm({ ...flagForm, value: e.target.value })}
                />
                {flagForm.mode === "edit" && (
                  <p className="text-xs text-subtle">改名后，引用该 flag 的方案输出会自动使用新值。</p>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setFlagForm(null)}>
                  取消
                </Button>
                <Button type="submit" disabled={flagBusy}>
                  确定
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* flag 删除确认（含引用提示） */}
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
            删除后，引用它的方案将不再包含该 flag。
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
