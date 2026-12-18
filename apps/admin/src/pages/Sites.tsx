import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { notify, StateEmpty, StateLoading } from "@/components/common";
import { Plus } from "lucide-react";
import type { ResourceSite, Site, SpiderType } from "@tvbox-hub/shared";
import {
  JAR_LINK_SYMBOL,
  SITE_TYPES,
  SITE_TYPE_LABELS,
  SPIDER_TYPES,
  SPIDER_TYPE_LABELS,
  SPIDER_TYPE_SHORT_LABELS,
  inferSpiderType,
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
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ResourceSiteDetailDialog } from "@/components/resource-site-detail-dialog";
import { SiteIcon } from "@/components/site-icon";
import { TablePagination, paginate } from "@/components/table-pagination";
import { ExternalLink } from "@/components/external-link";
import { TypeTreeFilter } from "@/components/type-tree-filter";
import { Textarea } from "@/components/ui/textarea";

const TYPE_OPTIONS = SITE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${SITE_TYPE_LABELS[t]}`,
}));

const SPIDER_OPTIONS = SPIDER_TYPES.map((t) => ({
  value: t,
  label: SPIDER_TYPE_LABELS[t],
}));

const URL_PATTERN = /^https?:\/\/.+/i;

interface SiteFormState {
  name: string;
  type: string;
  url: string;
  remark: string;
  ext: string;
  /** "none" = 未绑定 Jar 包；否则为 Jar 包 id 字符串 */
  jarId: string;
  spiderType: SpiderType;
  siteId: string;
}

interface JarOption {
  id: number;
  name: string;
  url: string;
}

const EMPTY_FORM: SiteFormState = {
  name: "",
  type: "1",
  url: "",
  remark: "",
  ext: "",
  jarId: "none",
  spiderType: "unknown",
  siteId: "auto",
};

function SitesPage() {
  const [items, setItems] = useState<Site[]>([]);
  const [siteOptions, setSiteOptions] = useState<ResourceSite[]>([]);
  const [jarOptions, setJarOptions] = useState<JarOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<number[]>([]);
  const [selectedSpiderTypes, setSelectedSpiderTypes] = useState<SpiderType[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [editing, setEditing] = useState<Site | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<SiteFormState>(EMPTY_FORM);
  const [spiderTypeTouched, setSpiderTypeTouched] = useState(false);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof SiteFormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Site | null>(null);
  const [detailSiteId, setDetailSiteId] = useState<number | null>(null);

  /** Jar 包只对 Java 站点接口（type=3 且 spiderType=java）有意义 */
  const isJavaSite = form.type === "3" && form.spiderType === "java";

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    selectedTypes.forEach((t) => p.append("type", String(t)));
    selectedSpiderTypes.forEach((s) => p.append("spiderType", s));
    return p.toString();
  }, [search, selectedTypes, selectedSpiderTypes]);

  /** Jar 包 id → 名称，供 Java 接口地址列展示所属 Jar */
  const jarNameById = useMemo(
    () => new Map(jarOptions.map((jar) => [jar.id, jar.name] as const)),
    [jarOptions],
  );

  /** 资源站 id → 图标地址，供「所属站点」列在名称前展示 favicon */
  const siteIconById = useMemo(
    () => new Map(siteOptions.map((site) => [site.id, site.iconUrl] as const)),
    [siteOptions],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/sites?${queryParams}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Site[] };
      setItems(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载站点接口列表失败");
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  const loadSiteOptions = useCallback(async () => {
    try {
      const res = await fetch("/api/resource-sites");
      if (!res.ok) return;
      const body = (await res.json()) as { items: ResourceSite[] };
      setSiteOptions(body.items ?? []);
    } catch {
      // 站点选项加载失败不阻断接口列表
    }
  }, []);

  const loadJarOptions = useCallback(async () => {
    try {
      const res = await fetch("/api/settings-pools");
      if (!res.ok) return;
      const body = (await res.json()) as { spiderJars: JarOption[] };
      setJarOptions(body.spiderJars ?? []);
    } catch {
      // Jar 包选项加载失败不阻断接口列表
    }
  }, []);

  useEffect(() => {
    void load();
    void loadSiteOptions();
    void loadJarOptions();
  }, [load, loadSiteOptions, loadJarOptions]);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [search, selectedTypes, selectedSpiderTypes]);

  useEffect(() => {
    const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
    setPage((p) => Math.min(p, pageCount));
  }, [items.length, pageSize]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setSpiderTypeTouched(false);
    setFormErrors({});
    setFormOpen(true);
  }

  function openEdit(site: Site) {
    setEditing(site);
    setForm({
      name: site.name,
      type: String(site.type),
      url: site.url,
      remark: site.remark ?? "",
      ext: site.ext ?? "",
      jarId: site.jarId ? String(site.jarId) : "none",
      spiderType: site.spiderType ?? inferSpiderType(site.url),
      siteId: site.siteId ? String(site.siteId) : "none",
    });
    setSpiderTypeTouched(false);
    setFormErrors({});
    setFormOpen(true);
  }

  function refreshSpiderType(type: string, url: string, touched: boolean) {
    if (type !== "3" || touched) return;
    const inferred = inferSpiderType(url);
    setForm((prev) => (prev.spiderType === inferred ? prev : { ...prev, spiderType: inferred }));
  }

  function validateForm(): boolean {
    const errors: typeof formErrors = {};
    if (!form.name.trim()) errors.name = "请输入站点名称";
    if (!form.url.trim()) errors.url = "请输入接口地址";
    else if (form.type !== "3" && !URL_PATTERN.test(form.url.trim())) {
      errors.url = "必须是 http(s):// 开头的 URL";
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!validateForm()) return;
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/sites/${editing.id}` : "/api/sites", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          type: Number(form.type),
          url: form.url.trim(),
          remark: form.remark.trim() || undefined,
          ext: form.ext.trim() || null,
          jarId: isJavaSite && form.jarId !== "none" ? Number(form.jarId) : null,
          spiderType: form.type === "3" ? form.spiderType : null,
          ...(form.siteId === "auto"
            ? {}
            : { siteId: form.siteId === "none" ? null : Number(form.siteId) }),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        notify.error(body.error ?? "保存失败");
        return;
      }
      notify.success(editing ? "站点接口已更新" : "站点接口已添加");
      setFormOpen(false);
      setEditing(null);
      await load();
      void loadSiteOptions();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(site: Site) {
    const res = await fetch(`/api/sites/${site.id}`, { method: "DELETE" });
    if (!res.ok) {
      notify.error("删除失败");
      return;
    }
    notify.success("站点接口已删除");
    await load();
    void loadSiteOptions();
  }

  function toggleSelected(id: number, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedIds(new Set(items.map((s) => s.id)));
  }

  function invertSelectedVisible() {
    setSelectedIds((prev) => {
      const next = new Set<number>();
      for (const s of items) {
        if (!prev.has(s.id)) next.add(s.id);
      }
      return next;
    });
  }

  async function handleBatchDelete() {
    if (!selectedIds.size) return;
    setBatchBusy(true);
    try {
      const res = await fetch("/api/sites/batch/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selectedIds] }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        deleted?: number;
        missing?: number;
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "批量删除失败");
        return;
      }
      notify.success(
        `已删除 ${body.deleted ?? 0} 个接口` + (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      setBatchDeleteOpen(false);
      setSelectedIds(new Set());
      await load();
      void loadSiteOptions();
    } finally {
      setBatchBusy(false);
    }
  }

  const paged = paginate(items, page, pageSize);

  return (
    <Card>
      <CardHeader>
        <CardTitle>站点接口</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {batchMode ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setBatchMode(false);
                  setSelectedIds(new Set());
                }}
              >
                取消勾选
              </Button>
              <Button variant="ghost" size="sm" onClick={selectAllVisible}>
                全选
              </Button>
              <Button variant="ghost" size="sm" onClick={invertSelectedVisible}>
                反选
              </Button>
              <span className="text-xs tabular-nums text-muted-foreground">
                已选 {selectedIds.size}/{items.length}
              </span>
              <Button
                variant="destructive"
                size="sm"
                disabled={batchBusy || selectedIds.size === 0}
                onClick={() => setBatchDeleteOpen(true)}
              >
                批量删除
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setBatchMode(true)}>
              批量操作
            </Button>
          )}
          <Button onClick={openCreate}>
            <Plus />
            添加接口
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input
            placeholder="按名称搜索"
            className="w-56"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <TypeTreeFilter
            selectedTypes={selectedTypes}
            selectedSpiderTypes={selectedSpiderTypes}
            onChange={(types, spiderTypes) => {
              setSelectedTypes(types);
              setSelectedSpiderTypes(spiderTypes);
            }}
          />
        </div>

        {loading ? (
          <StateLoading />
        ) : items.length === 0 ? (
          <StateEmpty description="还没有站点接口——点右上角「添加接口」" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {batchMode && <TableHead className="w-10">选择</TableHead>}
                <TableHead>名称</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>接口地址</TableHead>
                <TableHead>所属站点</TableHead>
                <TableHead>备注</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paged.items.map((site) => (
                <TableRow key={site.id}>
                  {batchMode && (
                    <TableCell>
                      <Checkbox
                        checked={selectedIds.has(site.id)}
                        onCheckedChange={(checked) => toggleSelected(site.id, checked === true)}
                        aria-label={`选择 ${site.name}`}
                      />
                    </TableCell>
                  )}
                  <TableCell className="max-w-44 truncate font-medium">{site.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {site.type} · {SITE_TYPE_LABELS[site.type]}
                      {site.type === 3 &&
                        ` / ${site.spiderType ? SPIDER_TYPE_SHORT_LABELS[site.spiderType] : "未分类"}`}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-72 truncate font-mono text-xs text-muted-foreground">
                    <div className="flex items-center gap-2 truncate">
                      <span className="truncate">
                        {/^https?:\/\//i.test(site.url) ? (
                          <ExternalLink href={site.url} className="text-xs text-muted-foreground" />
                        ) : (
                          site.url
                        )}
                      </span>
                      {site.spiderType === "java" && (
                        <span className="shrink-0 text-subtle">
                          <span aria-hidden>{JAR_LINK_SYMBOL}</span>{" "}
                          JAR:{" "}
                          {site.jarId ? (jarNameById.get(site.jarId) ?? "已失效") : "未绑定"}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-36 truncate text-sm">
                    {site.siteId ? (
                      <button
                        type="button"
                        className="cursor-pointer text-left font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={() => setDetailSiteId(site.siteId!)}
                        title="查看站点详情"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <SiteIcon
                            url={site.siteId ? (siteIconById.get(site.siteId) ?? null) : null}
                            name={site.siteName ?? `站点 #${site.siteId}`}
                          />
                          {site.siteName ?? `站点 #${site.siteId}`}
                        </span>
                      </button>
                    ) : (
                      <span className="text-subtle">未关联</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-40 truncate text-muted-foreground">
                    {site.remark ?? "-"}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      <Button variant="link" size="sm" onClick={() => openEdit(site)}>
                        编辑
                      </Button>
                      <Button variant="link-danger" size="sm" onClick={() => setDeleteTarget(site)}>
                        删除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {items.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-subtle">共 {items.length} 个站点接口</p>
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

      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "编辑站点接口" : "添加站点接口"}</DialogTitle>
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
              <Label htmlFor="site-owner">所属站点</Label>
              <Select value={form.siteId} onValueChange={(v) => setForm({ ...form, siteId: v })}>
                <SelectTrigger id="site-owner" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">自动按 host 匹配</SelectItem>
                  <SelectItem value="none">不关联</SelectItem>
                  {siteOptions.map((site) => (
                    <SelectItem key={site.id} value={String(site.id)}>
                      {site.name}（{site.host}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-type">类型</Label>
              <Select
                value={form.type}
                onValueChange={(v) => {
                  setForm({ ...form, type: v });
                  setSpiderTypeTouched(false);
                  refreshSpiderType(v, form.url, false);
                }}
              >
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
            {form.type === "3" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="site-spider-type">爬虫类型</Label>
                <Select
                  value={form.spiderType}
                  onValueChange={(v) => {
                    setSpiderTypeTouched(true);
                    setForm({ ...form, spiderType: v as SpiderType });
                  }}
                >
                  <SelectTrigger id="site-spider-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SPIDER_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-url">接口地址</Label>
              <Input
                id="site-url"
                placeholder="https://example.com/api.php/provide/vod"
                value={form.url}
                onChange={(e) => {
                  setForm({ ...form, url: e.target.value });
                  refreshSpiderType(form.type, e.target.value, spiderTypeTouched);
                }}
              />
              {formErrors.url && <p className="text-xs text-danger">{formErrors.url}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-remark">备注</Label>
              <Textarea
                id="site-remark"
                rows={2}
                maxLength={500}
                value={form.remark}
                onChange={(e) => setForm({ ...form, remark: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-ext">扩展参数（ext）</Label>
              <Textarea
                id="site-ext"
                rows={2}
                maxLength={2000}
                value={form.ext}
                onChange={(e) => setForm({ ...form, ext: e.target.value })}
              />
            </div>
            {isJavaSite && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="site-jar">绑定的 Jar 包（Java 爬虫源）</Label>
                <Select
                  value={form.jarId}
                  onValueChange={(v) => setForm({ ...form, jarId: v })}
                >
                  <SelectTrigger id="site-jar">
                    <SelectValue placeholder="不绑定" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">不绑定</SelectItem>
                    {jarOptions.map((jar) => (
                      <SelectItem key={jar.id} value={String(jar.id)}>
                        {jar.name} · {jar.url}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
            <AlertDialogTitle>确认删除该站点接口？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后将从所有方案成员中移除；所属站点的检测记录不受影响。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete(deleteTarget!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认批量删除？</AlertDialogTitle>
            <AlertDialogDescription>
              将删除已选的 {selectedIds.size} 个站点接口，并从所有方案中移除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction disabled={batchBusy} onClick={() => void handleBatchDelete()}>
              确定
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ResourceSiteDetailDialog siteId={detailSiteId} onClose={() => setDetailSiteId(null)} />
    </Card>
  );
}


export default function Sites() {
  return (
    <PageShell>
      <SitesPage />
    </PageShell>
  );
}
