import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { notify, StateEmpty, StateLoading } from "@/components/common";
import { Plus, Zap } from "lucide-react";
import type { ResourceSite, ResourceSiteDetail, Site } from "@tvbox-hub/shared";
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
import { Textarea } from "@/components/ui/textarea";
import { ExternalLink } from "@/components/external-link";
import { ResourceSiteDetailDialog } from "@/components/resource-site-detail-dialog";
import { SiteIcon } from "@/components/site-icon";

interface HealthRecord {
  id: number;
  ok: boolean;
  latencyMs: number | null;
  reason: string | null;
  checkedAt: string;
}

const HEALTH_LABELS: Record<string, { label: string; variant: "default" | "ok" | "danger" }> = {
  unknown: { label: "未测", variant: "default" },
  ok: { label: "可用", variant: "ok" },
  failed: { label: "失效", variant: "danger" },
};

interface FormState {
  host: string;
  name: string;
  remark: string;
  defaultInterfaceId: string;
}

const EMPTY_FORM: FormState = { host: "", name: "", remark: "", defaultInterfaceId: "" };
const HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;

function ResourceSitesPage() {
  const [items, setItems] = useState<ResourceSite[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [healthFilter, setHealthFilter] = useState("all");
  const [editing, setEditing] = useState<ResourceSite | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ResourceSite | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [recordsFor, setRecordsFor] = useState<ResourceSite | null>(null);
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [detailSiteId, setDetailSiteId] = useState<number | null>(null);
  const [editInterfaces, setEditInterfaces] = useState<Site[]>([]);
  const [editInterfacesLoading, setEditInterfacesLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (healthFilter !== "all") params.set("health", healthFilter);
      const res = await fetch(`/api/resource-sites?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: ResourceSite[] };
      setItems(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载站点列表失败");
    } finally {
      setLoading(false);
    }
  }, [search, healthFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setEditInterfaces([]);
    setFormOpen(true);
  }

  async function openEdit(site: ResourceSite) {
    setEditing(site);
    setForm({
      host: site.host,
      name: site.name,
      remark: site.remark ?? "",
      defaultInterfaceId: site.defaultInterfaceId ? String(site.defaultInterfaceId) : "",
    });
    setFormErrors({});
    setFormOpen(true);
    setEditInterfaces([]);
    setEditInterfacesLoading(true);
    try {
      const res = await fetch(`/api/resource-sites/${site.id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as ResourceSiteDetail;
      setEditInterfaces(body.interfaces);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载站点接口失败");
    } finally {
      setEditInterfacesLoading(false);
    }
  }

  function validateForm(): boolean {
    const errors: typeof formErrors = {};
    const host = form.host.trim().toLowerCase();
    if (!host) errors.host = "请输入 host";
    else if (!HOST_PATTERN.test(host)) errors.host = "host 必须是域名[:端口]格式";
    if (!form.name.trim()) errors.name = "请输入站点名称";
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!validateForm()) return;
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/resource-sites/${editing.id}` : "/api/resource-sites", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: form.host.trim(),
          name: form.name.trim(),
          remark: form.remark.trim() || undefined,
          ...(editing ? { defaultInterfaceId: form.defaultInterfaceId ? Number(form.defaultInterfaceId) : null } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        notify.error(body.error ?? "保存失败");
        return;
      }
      notify.success(editing ? "站点已更新" : "站点已添加");
      setFormOpen(false);
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/resource-sites/${deleteTarget.id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      notify.error(body.error ?? "删除失败");
      return;
    }
    notify.success("站点已删除，其下接口已解除关联");
    setDeleteTarget(null);
    await load();
  }

  async function handleCheck(site: ResourceSite) {
    setCheckingId(site.id);
    try {
      const res = await fetch(`/api/resource-sites/${site.id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        reason?: string;
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "检测失败");
        return;
      }
      if (body.ok) notify.success(`${site.name}：可用（${body.latencyMs}ms）`);
      else notify.warning(`${site.name}：失效（${body.reason ?? "未知原因"}）`);
      await load();
    } finally {
      setCheckingId(null);
    }
  }

  async function handleCheckAll() {
    setCheckingAll(true);
    try {
      const res = await fetch("/api/resource-sites/check-all", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        checked?: number;
        results?: Array<{ ok: boolean }>;
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "检测失败");
        return;
      }
      const ok = (body.results ?? []).filter((r) => r.ok).length;
      notify.success(`已检测 ${body.checked ?? 0} 个站点：${ok} 可用`);
      await load();
    } finally {
      setCheckingAll(false);
    }
  }

  async function openRecords(site: ResourceSite) {
    setRecordsFor(site);
    setRecordsLoading(true);
    try {
      const res = await fetch(`/api/resource-sites/${site.id}/health-records`);
      const body = (await res.json().catch(() => ({}))) as { items?: HealthRecord[] };
      setRecords(body.items ?? []);
    } finally {
      setRecordsLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>站点</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={checkingAll} onClick={() => void handleCheckAll()}>
            <Zap />
            检测全部
          </Button>
          <Button onClick={openCreate}>
            <Plus />
            新建站点
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input
            placeholder="按站点名称搜索"
            className="w-56"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select value={healthFilter} onValueChange={setHealthFilter}>
            <SelectTrigger className="w-32" aria-label="健康筛选">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部状态</SelectItem>
              {Object.entries(HEALTH_LABELS).map(([key, value]) => (
                <SelectItem key={key} value={key}>
                  {value.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {loading ? (
          <StateLoading />
        ) : items.length === 0 ? (
          <StateEmpty description="还没有站点——点右上角「新建站点」添加一个互联网影视资源站" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>网址</TableHead>
                <TableHead>接口</TableHead>
                <TableHead>状态（延迟）</TableHead>
                <TableHead>备注</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((site) => {
                const health = HEALTH_LABELS[site.healthStatus] ?? HEALTH_LABELS.unknown!;
                return (
                  <TableRow key={site.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-1.5">
                        <SiteIcon url={site.iconUrl} name={site.name} host={site.host} />
                        {site.name}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-72 truncate font-mono text-xs text-muted-foreground">
                      <ExternalLink href={`https://${site.host}`} className="text-muted-foreground">
                        {`https://${site.host}`}
                      </ExternalLink>
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        className="cursor-pointer tabular-nums underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={() => setDetailSiteId(site.id)}
                        title="查看接口详情"
                      >
                        {site.interfaceCount}
                      </button>
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        aria-label="查看检测记录"
                        className="flex cursor-pointer items-center gap-1.5 rounded-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={() => void openRecords(site)}
                        title="查看检测记录"
                      >
                        <Badge variant={health.variant}>{health.label}</Badge>
                        {site.lastCheck?.latencyMs != null && (
                          <span className="tabular-nums text-xs text-muted-foreground">
                            {site.lastCheck.latencyMs}ms
                          </span>
                        )}
                      </button>
                    </TableCell>
                    <TableCell className="max-w-60 truncate text-muted-foreground">
                      {site.remark ?? "-"}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-0.5">
                        <Button variant="link" size="sm" disabled={checkingId === site.id} onClick={() => void handleCheck(site)}>
                          检测
                        </Button>
                        <Button variant="link" size="sm" onClick={() => setDetailSiteId(site.id)}>
                          查看
                        </Button>
                        <Button variant="link" size="sm" onClick={() => void openEdit(site)}>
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
      </CardContent>

      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑站点" : "新建站点"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="resource-site-host">Host</Label>
              <Input
                id="resource-site-host"
                placeholder="如：example.com 或 example.com:8080"
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
              />
              {formErrors.host && <p className="text-xs text-danger">{formErrors.host}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="resource-site-name">站点名称</Label>
              <Input
                id="resource-site-name"
                placeholder="显示在 TVBox 站点列表中"
                maxLength={100}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
              {formErrors.name && <p className="text-xs text-danger">{formErrors.name}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="resource-site-remark">备注</Label>
              <Textarea
                id="resource-site-remark"
                rows={2}
                maxLength={500}
                value={form.remark}
                onChange={(e) => setForm({ ...form, remark: e.target.value })}
              />
            </div>
            {editing && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="resource-site-default">默认接口</Label>
                <Select
                  value={form.defaultInterfaceId || "__none__"}
                  onValueChange={(value) =>
                    setForm({ ...form, defaultInterfaceId: value === "__none__" ? "" : value })
                  }
                >
                  <SelectTrigger id="resource-site-default" className="w-full">
                    <SelectValue placeholder={editInterfacesLoading ? "加载接口…" : "选择默认接口"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">不设置（取创建最早的接口）</SelectItem>
                    {editInterfaces.map((entry) => (
                      <SelectItem key={entry.id} value={String(entry.id)}>
                        {entry.name} · #{entry.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-subtle">仅可选择该站点下已关联的接口。</p>
              </div>
            )}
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

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该站点？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后「{deleteTarget?.name ?? ""}」下的接口只解除关联，不会被删除；检测记录随站点清除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={recordsFor !== null} onOpenChange={(open) => !open && setRecordsFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{recordsFor ? `检测记录：${recordsFor.name}` : "检测记录"}</DialogTitle>
          </DialogHeader>
          {recordsLoading ? (
            <StateLoading />
          ) : records.length === 0 ? (
            <StateEmpty description="还没有检测记录" />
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

      <ResourceSiteDetailDialog siteId={detailSiteId} onClose={() => setDetailSiteId(null)} />
    </Card>
  );
}


export default function ResourceSites() {
  return (
    <PageShell>
      <ResourceSitesPage />
    </PageShell>
  );
}
