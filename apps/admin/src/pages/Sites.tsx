import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Plus, Zap } from "lucide-react";
import type { Site, SpiderType } from "@tvbox-hub/shared";
import {
  HEALTH_STATUSES,
  SITE_TYPES,
  SITE_TYPE_LABELS,
  SPIDER_TYPES,
  SPIDER_TYPE_LABELS,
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
import { ExternalLink } from "@/components/external-link";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";

interface HealthRecord {
  id: number;
  ok: boolean;
  latencyMs: number | null;
  reason: string | null;
  checkedAt: string;
}

/** 生命周期精测的单步结果 */
interface SpiderStep {
  action: string;
  ok: boolean;
  error: string | null;
  host: string | null;
  style: string;
  mode?: string;
  httpCode?: number | null;
  url?: string | null;
  result?: string | null;
  hasData?: boolean;
  ms: number;
  logs: string[];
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

const SPIDER_OPTIONS = SPIDER_TYPES.map((t) => ({
  value: t,
  label: SPIDER_TYPE_LABELS[t],
}));

const URL_PATTERN = /^https?:\/\/.+/i;

interface SiteFormState {
  name: string;
  type: string;
  url: string;
  portalUrl: string;
  remark: string;
  /** 文本标签（可多个） */
  tags: string[];
  /** 爬虫类型；仅 type=3 有意义 */
  spiderType: SpiderType;
}

const EMPTY_FORM: SiteFormState = {
  name: "",
  type: "1",
  url: "",
  portalUrl: "",
  remark: "",
  tags: [],
  spiderType: "unknown",
};

const TAG_MAX_COUNT = 20;
const TAG_MAX_LENGTH = 30;

export default function Sites() {
  const [items, setItems] = useState<Site[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [healthFilter, setHealthFilter] = useState<string>("all");
  /** 客户端分页：筛选条件变化时回到第一页 */
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [tagFilter, setTagFilter] = useState("");
  const [spiderTypeFilter, setSpiderTypeFilter] = useState<string>("all");

  const [editing, setEditing] = useState<Site | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<SiteFormState>(EMPTY_FORM);
  const [tagDraft, setTagDraft] = useState("");
  /** 用户是否手动改过爬虫类型：改过就不再随 URL 自动推断覆盖 */
  const [spiderTypeTouched, setSpiderTypeTouched] = useState(false);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof SiteFormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Site | null>(null);
  const [recordsFor, setRecordsFor] = useState<Site | null>(null);
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  /* JS 爬虫生命周期精测 */
  const [spiderFor, setSpiderFor] = useState<Site | null>(null);
  const [spiderSteps, setSpiderSteps] = useState<SpiderStep[]>([]);
  const [spiderRunning, setSpiderRunning] = useState(false);
  const [spiderKeyword, setSpiderKeyword] = useState("测试");

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    if (typeFilter !== "all") p.set("type", typeFilter);
    if (healthFilter !== "all") p.set("health", healthFilter);
    if (tagFilter.trim()) p.set("tag", tagFilter.trim());
    if (spiderTypeFilter !== "all") p.set("spiderType", spiderTypeFilter);
    return p.toString();
  }, [search, typeFilter, healthFilter, tagFilter, spiderTypeFilter]);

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
  }, [search, typeFilter, healthFilter, tagFilter, spiderTypeFilter]);

  // 删除条目后页码可能越界，收敛到最后一页
  useEffect(() => {
    const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
    setPage((p) => Math.min(p, pageCount));
  }, [items.length, pageSize]);

  /* ---------------- 新增 / 编辑 ---------------- */

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setTagDraft("");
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
      portalUrl: site.portalUrl ?? "",
      remark: site.remark ?? "",
      tags: [...site.tags],
      spiderType: site.spiderType ?? inferSpiderType(site.url),
    });
    setTagDraft("");
    setSpiderTypeTouched(false);
    setFormErrors({});
    setFormOpen(true);
  }

  /** 类型或地址变化时自动推断爬虫类型；用户手选过则不再覆盖 */
  function refreshSpiderType(type: string, url: string, touched: boolean) {
    if (type !== "3" || touched) return;
    const inferred = inferSpiderType(url);
    setForm((prev) => (prev.spiderType === inferred ? prev : { ...prev, spiderType: inferred }));
  }

  /** 标签输入：回车或点「添加」入列，做与服务端一致的空白/重复/数量/长度校验 */
  function addTag() {
    const tag = tagDraft.trim();
    if (!tag) return;
    if (tag.length > TAG_MAX_LENGTH) {
      toast.error(`单个标签不能超过 ${TAG_MAX_LENGTH} 字`);
      return;
    }
    if (form.tags.includes(tag)) {
      toast.error("标签已存在");
      return;
    }
    if (form.tags.length >= TAG_MAX_COUNT) {
      toast.error(`最多添加 ${TAG_MAX_COUNT} 个标签`);
      return;
    }
    setForm({ ...form, tags: [...form.tags, tag] });
    setTagDraft("");
  }

  function validateForm(): boolean {
    const errors: typeof formErrors = {};
    if (!form.name.trim()) errors.name = "请输入站点名称";
    if (!form.url.trim()) errors.url = "请输入接口地址";
    // 爬虫源允许 csp_ 类名 / ./demo.js 等非 URL 形式
    else if (form.type !== "3" && !URL_PATTERN.test(form.url.trim())) {
      errors.url = "必须是 http(s):// 开头的 URL";
    }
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
          tags: form.tags,
          spiderType: form.type === "3" ? form.spiderType : null,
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

  /** JS 爬虫生命周期精测：分步调用 init / home / search / full */
  async function runSpiderTest(site: Site, action: "init" | "home" | "search" | "full") {
    setSpiderRunning(true);
    try {
      const res = await fetch(`/api/sites/${site.id}/spider-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, keyword: spiderKeyword }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        steps?: SpiderStep[];
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "精测失败");
        return;
      }
      setSpiderSteps(body.steps ?? []);
    } finally {
      setSpiderRunning(false);
    }
  }

  function openSpiderTest(site: Site) {
    setSpiderFor(site);
    setSpiderSteps([]);
    setSpiderKeyword("测试");
    void runSpiderTest(site, "init");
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
          <Input
            placeholder="按标签筛选"
            className="w-40"
            aria-label="标签筛选"
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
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
          <Select value={spiderTypeFilter} onValueChange={setSpiderTypeFilter}>
            <SelectTrigger className="w-36" aria-label="爬虫类型筛选">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部爬虫类型</SelectItem>
              {SPIDER_OPTIONS.map((o) => (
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
                <TableHead>爬虫类型</TableHead>
                <TableHead>标签</TableHead>
                <TableHead>接口地址</TableHead>
                <TableHead>资源站 Host</TableHead>
                <TableHead>健康（最近延迟）</TableHead>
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
                    <TableCell>
                      {site.type === 3 ? (
                        <Badge variant={site.spiderType === "unknown" ? "default" : "primary"}>
                          {site.spiderType
                            ? SPIDER_TYPE_LABELS[site.spiderType]
                            : "未分类"}
                        </Badge>
                      ) : (
                        <span className="text-subtle">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex max-w-44 flex-wrap gap-1">
                        {site.tags.length === 0 ? (
                          <span className="text-subtle">-</span>
                        ) : (
                          site.tags.map((tag) => (
                            <Badge key={tag} variant="outline">{tag}</Badge>
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-72 truncate font-mono text-xs text-muted-foreground">
                      {/^https?:\/\//i.test(site.url) ? (
                        <ExternalLink href={site.url} className="text-xs text-muted-foreground" />
                      ) : (
                        site.url
                      )}
                    </TableCell>
                    <TableCell className="max-w-40 truncate font-mono text-xs text-muted-foreground">
                      {site.host ? (
                        <ExternalLink
                          href={`https://${site.host}`}
                          className="text-xs text-muted-foreground"
                        >
                          {site.host}
                        </ExternalLink>
                      ) : (
                        <span className="text-subtle">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        className="flex cursor-pointer items-center gap-1.5 rounded-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={() => void openRecords(site)}
                        title="查看测活记录"
                      >
                        <Badge variant={health.variant}>{health.label}</Badge>
                        {site.lastCheck && (
                          <span className="tabular-nums text-xs text-muted-foreground">
                            {site.lastCheck.latencyMs !== null
                              ? `${site.lastCheck.latencyMs}ms`
                              : "-"}
                          </span>
                        )}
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
                        {site.type === 3 && site.spiderType === "js" && (
                          <Button variant="link" size="sm" onClick={() => openSpiderTest(site)}>
                            精测
                          </Button>
                        )}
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
                <p className="text-xs text-subtle">按接口地址自动识别，可手动修正；改动地址后会重新识别。</p>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-tags">标签（可添加多个文本标签）</Label>
              <div className="flex gap-2">
                <Input
                  id="site-tags"
                  placeholder="输入标签后回车，如：常用、爬虫"
                  maxLength={TAG_MAX_LENGTH}
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                />
                <Button type="button" variant="secondary" onClick={addTag}>
                  添加标签
                </Button>
              </div>
              {form.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {form.tags.map((tag) => (
                    <Badge key={tag} variant="primary">
                      {tag}
                      <button
                        type="button"
                        className="cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        aria-label={`移除标签 ${tag}`}
                        onClick={() => setForm({ ...form, tags: form.tags.filter((t) => t !== tag) })}
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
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

      {/* JS 爬虫生命周期精测 */}
      <Dialog open={spiderFor !== null} onOpenChange={(open) => !open && setSpiderFor(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>JS 爬虫精测：{spiderFor?.name}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="搜索关键词"
              className="w-40"
              placeholder="搜索关键词"
              value={spiderKeyword}
              onChange={(e) => setSpiderKeyword(e.target.value)}
            />
            {(
              [
                ["init", "重新加载"],
                ["home", "首页"],
                ["search", "搜索"],
                ["full", "全流程"],
              ] as const
            ).map(([action, label]) => (
              <Button
                key={action}
                variant="secondary"
                size="sm"
                disabled={spiderRunning || spiderFor === null}
                onClick={() => void runSpiderTest(spiderFor!, action)}
              >
                {label}
              </Button>
            ))}
          </div>
          {spiderRunning && <Spinner text="正在执行规则…" />}
          <div className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto">
            {spiderSteps.map((step, i) => (
              <div key={`${step.action}-${i}`} className="rounded-base border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{step.action}</span>
                  <Badge variant={step.ok ? "ok" : "danger"}>{step.ok ? "通过" : "失败"}</Badge>
                  {step.hasData && <Badge variant="primary">有数据</Badge>}
                  {step.mode && <Badge variant="outline">{step.mode}</Badge>}
                  <span className="text-xs text-muted-foreground">{step.ms}ms</span>
                  {step.host && (
                    <ExternalLink href={`https://${step.host}`} className="text-xs text-subtle">
                      {step.host}
                    </ExternalLink>
                  )}
                </div>
                {step.error && <p className="mt-2 text-xs text-danger">{step.error}</p>}
                {step.result && (
                  <pre className="mt-2 max-h-40 overflow-auto rounded-base bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
                    {step.result}
                  </pre>
                )}
                {step.logs.length > 0 && (
                  <pre className="mt-2 max-h-32 overflow-auto rounded-base bg-muted p-2 font-mono text-xs whitespace-pre-wrap text-muted-foreground">
                    {step.logs.join("\n")}
                  </pre>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

    </Card>
  );
}
