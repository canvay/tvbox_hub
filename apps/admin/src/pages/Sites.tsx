import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { FolderOpen, Plus, Zap } from "lucide-react";
import type { Site } from "@tvbox-hub/shared";
import { HEALTH_STATUSES, SITE_TYPES, SITE_TYPE_LABELS } from "@tvbox-hub/shared";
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
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePagination, paginate } from "@/components/table-pagination";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";

interface HealthRecord {
  id: number;
  ok: boolean;
  latencyMs: number | null;
  reason: string | null;
  checkedAt: string;
}

interface SiteGroupLite {
  id: number;
  name: string;
  siteCount: number;
}

const HEALTH_LABELS: Record<string, { label: string; variant: "default" | "ok" | "danger" }> = {
  unknown: { label: "未测", variant: "default" },
  ok: { label: "可用", variant: "ok" },
  failed: { label: "失效", variant: "danger" },
};

const TYPE_OPTIONS = SITE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${SITE_TYPE_LABELS[t]}`,
}));

const URL_PATTERN = /^https?:\/\/.+/i;

interface SiteFormState {
  name: string;
  type: string;
  url: string;
  portalUrl: string;
  remark: string;
  /** "none" = 未分组 */
  groupId: string;
}

const EMPTY_FORM: SiteFormState = { name: "", type: "1", url: "", portalUrl: "", remark: "", groupId: "none" };

export default function Sites() {
  const [items, setItems] = useState<Site[]>([]);
  const [groups, setGroups] = useState<SiteGroupLite[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [healthFilter, setHealthFilter] = useState<string>("all");
  /** 客户端分页：筛选条件变化时回到第一页 */
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  /* 分组管理弹窗状态 */
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [renameDrafts, setRenameDrafts] = useState<Record<number, string>>({});
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<SiteGroupLite | null>(null);

  const [editing, setEditing] = useState<Site | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<SiteFormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof SiteFormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Site | null>(null);
  const [recordsFor, setRecordsFor] = useState<Site | null>(null);
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    if (typeFilter !== "all") p.set("type", typeFilter);
    if (healthFilter !== "all") p.set("health", healthFilter);
    return p.toString();
  }, [search, typeFilter, healthFilter]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/sites?${queryParams}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Site[] };
      setItems(body.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载站点列表失败");
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, healthFilter]);

  // 删除条目后页码可能越界，收敛到最后一页
  useEffect(() => {
    const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
    setPage((p) => Math.min(p, pageCount));
  }, [items.length, pageSize]);

  const loadGroups = useCallback(async () => {
    const res = await fetch("/api/site-groups");
    if (res.ok) {
      const body = (await res.json()) as { items: SiteGroupLite[] };
      setGroups(body.items);
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  /* ---------------- 新增 / 编辑 ---------------- */

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormOpen(true);
  }

  function openEdit(site: Site) {
    setEditing(site);
    setForm({
      name: site.name,
      type: String(site.type),
      url: site.url,
      portalUrl: site.portalUrl ?? "",
      remark: site.remark ?? "",
      groupId: String(site.groupId ?? "none"),
    });
    setFormErrors({});
    setFormOpen(true);
  }

  function validateForm(): boolean {
    const errors: typeof formErrors = {};
    if (!form.name.trim()) errors.name = "请输入站点名称";
    if (!form.url.trim()) errors.url = "请输入接口地址";
    else if (!URL_PATTERN.test(form.url.trim())) errors.url = "必须是 http(s):// 开头的 URL";
    if (form.portalUrl.trim() && !URL_PATTERN.test(form.portalUrl.trim())) {
      errors.portalUrl = "必须是 http(s):// 开头的 URL";
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!validateForm()) return;
    setSaving(true);
    try {
      const url = editing ? `/api/sites/${editing.id}` : "/api/sites";
      const res = await fetch(url, {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          type: Number(form.type),
          url: form.url.trim(),
          portalUrl: form.portalUrl.trim() || undefined,
          remark: form.remark.trim() || undefined,
          groupId: form.groupId === "none" ? null : Number(form.groupId),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? "保存失败");
        return;
      }
      toast.success(editing ? "站点已更新" : "站点已添加");
      setFormOpen(false);
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(site: Site) {
    const res = await fetch(`/api/sites/${site.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("删除失败");
      return;
    }
    toast.success("站点已删除");
    await load();
  }

  /* ---------------- 站点分组管理 ---------------- */

  async function handleAddGroup() {
    if (!newGroupName.trim()) {
      toast.error("分组名称不能为空");
      return;
    }
    const res = await fetch("/api/site-groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newGroupName.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast.error(body.error ?? "添加失败");
      return;
    }
    toast.success("分组已添加");
    setNewGroupName("");
    await loadGroups();
  }

  async function handleRenameGroup(group: SiteGroupLite) {
    const name = (renameDrafts[group.id] ?? group.name).trim();
    if (!name || name === group.name) return;
    const res = await fetch(`/api/site-groups/${group.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast.error(body.error ?? "改名失败");
      return;
    }
    toast.success("分组已改名");
    await Promise.all([loadGroups(), load()]);
  }

  async function handleDeleteGroup(group: SiteGroupLite) {
    const res = await fetch(`/api/site-groups/${group.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("删除失败");
      return;
    }
    toast.success("分组已删除，站点回到未分组");
    await Promise.all([loadGroups(), load()]);
  }

  /** 单站测活：完成后刷新列表并提示结果 */
  async function handleCheck(site: Site) {
    setCheckingId(site.id);
    try {
      const res = await fetch(`/api/sites/${site.id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        reason?: string;
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "测活失败");
        return;
      }
      if (body.ok) {
        toast.success(`${site.name}：可用（${body.latencyMs}ms）`);
      } else {
        toast.warning(`${site.name}：失效（${body.reason ?? "未知原因"}）`);
      }
      await load();
    } finally {
      setCheckingId(null);
    }
  }

  /** 全部测活：并行探测所有站点 */
  async function handleCheckAll() {
    setCheckingAll(true);
    try {
      const res = await fetch("/api/sites/check-all", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        checked?: number;
        results?: Array<{ name: string; ok: boolean; reason?: string }>;
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "全部测活失败");
        return;
      }
      const failed = (body.results ?? []).filter((r) => !r.ok);
      toast.success(
        `已测活 ${body.checked} 个站点，${(body.results ?? []).length - failed.length} 个可用` +
          (failed.length ? `，${failed.length} 个失效` : ""),
      );
      await load();
    } finally {
      setCheckingAll(false);
    }
  }

  /** 打开健康记录弹窗 */
  async function openRecords(site: Site) {
    setRecordsFor(site);
    setRecordsLoading(true);
    try {
      const res = await fetch(`/api/sites/${site.id}/health-records`);
      const body = (await res.json().catch(() => ({}))) as { items?: HealthRecord[] };
      setRecords(body.items ?? []);
    } finally {
      setRecordsLoading(false);
    }
  }

  /* 配置导入已迁移至「配置管理 → 外部配置源」二级菜单（票 20） */

  const paged = paginate(items, page, pageSize);

  return (
    <Card>
      <CardHeader>
        <CardTitle>站点</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setGroupModalOpen(true)}>
            <FolderOpen />
            管理分组
          </Button>
          <Button variant="secondary" disabled={checkingAll} onClick={() => void handleCheckAll()}>
            <Zap />
            全部测活
          </Button>
          <Button onClick={openCreate}>
            <Plus />
            添加站点
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {/* 筛选区 */}
        <div className="mb-4 flex flex-wrap gap-2">
          <Input
            placeholder="按名称搜索"
            className="w-56"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="w-44" aria-label="类型筛选">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部类型</SelectItem>
              {TYPE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={healthFilter} onValueChange={setHealthFilter}>
            <SelectTrigger className="w-32" aria-label="健康筛选">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部健康</SelectItem>
              {HEALTH_STATUSES.map((h) => (
                <SelectItem key={h} value={h}>
                  {HEALTH_LABELS[h]!.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">还没有站点——点右上角「添加站点」</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>分组</TableHead>
                <TableHead>接口地址</TableHead>
                <TableHead>官网地址</TableHead>
                <TableHead>最近测活</TableHead>
                <TableHead>健康</TableHead>
                <TableHead>备注</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paged.items.map((site) => {
                const health = HEALTH_LABELS[site.healthStatus] ?? HEALTH_LABELS.unknown!;
                return (
                  <TableRow key={site.id}>
                    <TableCell className="max-w-44 truncate font-medium">{site.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {site.type} · {SITE_TYPE_LABELS[site.type]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {site.groupId !== null
                        ? (groups.find((g) => g.id === site.groupId)?.name ?? `#${site.groupId}`)
                        : "未分组"}
                    </TableCell>
                    <TableCell className="max-w-72 truncate font-mono text-xs text-muted-foreground">
                      {site.url}
                    </TableCell>
                    <TableCell className="max-w-40 truncate">
                      {site.portalUrl ? (
                        <a
                          href={site.portalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-foreground underline underline-offset-4 hover:text-primary"
                        >
                          {site.portalUrl.replace(/^https?:\/\//, "")}
                        </a>
                      ) : (
                        <span className="text-subtle">-</span>
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums text-xs text-muted-foreground">
                      {site.lastCheck
                        ? site.lastCheck.latencyMs !== null
                          ? `${site.lastCheck.latencyMs}ms`
                          : "-"
                        : "从未测过"}
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        className="cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={() => void openRecords(site)}
                        title="查看测活记录"
                      >
                        <Badge variant={health.variant}>{health.label}</Badge>
                      </button>
                    </TableCell>
                    <TableCell className="max-w-40 truncate text-muted-foreground">
                      {site.remark ?? "-"}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-0.5">
                        <Button variant="link" size="sm" disabled={checkingId === site.id} onClick={() => void handleCheck(site)}>
                          测活
                        </Button>
                        <Button variant="link" size="sm" onClick={() => void openRecords(site)}>
                          记录
                        </Button>
                        <Button variant="link" size="sm" onClick={() => openEdit(site)}>
                          编辑
                        </Button>
                        <Button variant="link-danger" size="sm" onClick={() => setDeleteTarget(site)}>
                          删除
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {items.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-subtle">共 {items.length} 个站点</p>
            <TablePagination
              total={items.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </div>
        )}
      </CardContent>

      {/* 新增 / 编辑弹窗 */}
      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑站点" : "添加站点"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-name">名称</Label>
              <Input
                id="site-name"
                placeholder="如：示例采集站"
                maxLength={100}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
              {formErrors.name && <p className="text-xs text-danger">{formErrors.name}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-type">类型</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger id="site-type" className="w-full">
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
              <Label htmlFor="site-group">分组</Label>
              <Select value={form.groupId} onValueChange={(v) => setForm({ ...form, groupId: v })}>
                <SelectTrigger id="site-group" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">未分组</SelectItem>
                  {groups.map((g) => (
                    <SelectItem key={g.id} value={String(g.id)}>
                      {g.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-url">接口地址</Label>
              <Input
                id="site-url"
                placeholder="https://example.com/api.php/provide/vod"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
              {formErrors.url && <p className="text-xs text-danger">{formErrors.url}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-portal">官网地址</Label>
              <Input
                id="site-portal"
                placeholder="选填；如 https://example.com"
                value={form.portalUrl}
                onChange={(e) => setForm({ ...form, portalUrl: e.target.value })}
              />
              {formErrors.portalUrl && <p className="text-xs text-danger">{formErrors.portalUrl}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-remark">备注</Label>
              <Textarea
                id="site-remark"
                placeholder="选填"
                rows={2}
                maxLength={500}
                value={form.remark}
                onChange={(e) => setForm({ ...form, remark: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={saving}>
                确定
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该站点？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后{deleteTarget ? `「${deleteTarget.name}」` : ""}的测活记录一并清除，且从所有方案成员中移除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete(deleteTarget!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 分组管理弹窗 */}
      <Dialog open={groupModalOpen} onOpenChange={setGroupModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>管理站点分组</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex gap-2">
              <Input
                placeholder="新分组名称"
                maxLength={50}
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void handleAddGroup()}
              />
              <Button variant="secondary" onClick={() => void handleAddGroup()}>
                添加分组
              </Button>
            </div>
            {groups.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">还没有分组</p>
            ) : (
              <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
                {groups.map((g) => (
                  <li key={g.id} className="flex items-center gap-2 rounded-base px-1 py-1">
                    <Input
                      className="h-8 flex-1"
                      defaultValue={g.name}
                      maxLength={50}
                      onChange={(e) =>
                        setRenameDrafts((prev) => ({ ...prev, [g.id]: e.target.value }))
                      }
                    />
                    <span className="shrink-0 text-xs text-muted-foreground">{g.siteCount} 个站点</span>
                    <Button variant="link" size="sm" onClick={() => void handleRenameGroup(g)}>
                      改名
                    </Button>
                    <Button variant="link-danger" size="sm" onClick={() => setDeleteGroupTarget(g)}>
                      删除
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 分组删除确认 */}
      <AlertDialog
        open={deleteGroupTarget !== null}
        onOpenChange={(open) => !open && setDeleteGroupTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该分组？</AlertDialogTitle>
            <AlertDialogDescription>
              分组内的站点不会被删除，回到未分组。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteGroup(deleteGroupTarget!)}>
              确定
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 测活记录 */}
      <Dialog open={recordsFor !== null} onOpenChange={(open) => !open && setRecordsFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{recordsFor ? `测活记录：${recordsFor.name}` : "测活记录"}</DialogTitle>
          </DialogHeader>
          {recordsLoading ? (
            <Spinner />
          ) : records.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">还没有测活记录</p>
          ) : (
            <div className="max-h-96 overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>时间</TableHead>
                    <TableHead>结果</TableHead>
                    <TableHead>延迟</TableHead>
                    <TableHead>原因</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {records.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(r.checkedAt).toLocaleString("zh-CN")}
                      </TableCell>
                      <TableCell>
                        <Badge variant={r.ok ? "ok" : "danger"}>{r.ok ? "可用" : "失效"}</Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {r.latencyMs === null ? "-" : `${r.latencyMs}ms`}
                      </TableCell>
                      <TableCell className="max-w-48 truncate text-muted-foreground">
                        {r.reason ?? "-"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>

    </Card>
  );
}
