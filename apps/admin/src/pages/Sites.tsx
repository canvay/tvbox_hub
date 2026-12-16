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
import { TypeTreeFilter } from "@/components/type-tree-filter";
import { TagMultiFilter, type TagOption } from "@/components/tag-multi-filter";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";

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
  /** 扩展参数（透传给爬虫/解析接口） */
  ext: string;
  /** 站点级 jar 包地址 */
  jar: string;
  searchable: 0 | 1;
  quickSearch: 0 | 1;
  filterable: 0 | 1;
  hide: 0 | 1;
  /** 分类白名单及重排序 */
  categories: string[];
  style: string;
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
  ext: "",
  jar: "",
  searchable: 1,
  quickSearch: 1,
  filterable: 1,
  hide: 0,
  categories: [],
  style: "",
  spiderType: "unknown",
};

const TAG_MAX_COUNT = 20;
const TAG_MAX_LENGTH = 30;

export default function Sites() {
  const [items, setItems] = useState<Site[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  /** 类型多选；空数组 = 全部类型。type=3 选中时 spiderTypes 为空 = 全部爬虫源 */
  const [selectedTypes, setSelectedTypes] = useState<number[]>([]);
  const [selectedSpiderTypes, setSelectedSpiderTypes] = useState<SpiderType[]>([]);
  const [healthFilter, setHealthFilter] = useState<string>("all");
  /** 客户端分页：筛选条件变化时回到第一页 */
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  /** 标签多选筛选（命中任一）；选项来自全量站点标签 */
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagOptions, setTagOptions] = useState<TagOption[]>([]);

  const [editing, setEditing] = useState<Site | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<SiteFormState>(EMPTY_FORM);
  const [tagDraft, setTagDraft] = useState("");
  const [categoryDraft, setCategoryDraft] = useState("");
  /** 用户是否手动改过爬虫类型：改过就不再随 URL 自动推断覆盖 */
  const [spiderTypeTouched, setSpiderTypeTouched] = useState(false);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof SiteFormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  /* 批量操作：默认只读，开启后显示勾选框与批量动作 */
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Site | null>(null);
  const [recordsFor, setRecordsFor] = useState<Site | null>(null);
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    selectedTypes.forEach((t) => p.append("type", String(t)));
    selectedSpiderTypes.forEach((s) => p.append("spiderType", s));
    if (healthFilter !== "all") p.set("health", healthFilter);
    selectedTags.forEach((tag) => p.append("tag", tag));
    return p.toString();
  }, [search, selectedTypes, selectedSpiderTypes, healthFilter, selectedTags]);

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

  /** 全量标签选项：与列表筛选解耦，只在新标签出现时需要刷新 */
  const loadTags = useCallback(async () => {
    try {
      const res = await fetch("/api/sites/tags");
      if (!res.ok) return;
      const body = (await res.json()) as { items?: TagOption[] };
      setTagOptions(body.items ?? []);
    } catch {
      // 标签选项加载失败不阻断列表
    }
  }, []);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  useEffect(() => {
    setPage(1);
    // 筛选变化后清空勾选，避免对不可见站点执行批量操作
    setSelectedIds(new Set());
  }, [search, selectedTypes, selectedSpiderTypes, healthFilter, selectedTags]);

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
    setCategoryDraft("");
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
      ext: site.ext ?? "",
      jar: site.jar ?? "",
      searchable: site.searchable,
      quickSearch: site.quickSearch,
      filterable: site.filterable,
      hide: site.hide,
      categories: [...site.categories],
      style: site.style ?? "",
      spiderType: site.spiderType ?? inferSpiderType(site.url),
    });
    setTagDraft("");
    setCategoryDraft("");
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

  function addCategory() {
    const category = categoryDraft.trim();
    if (!category) return;
    if (category.length > TAG_MAX_LENGTH) {
      toast.error(`单个分类不能超过 ${TAG_MAX_LENGTH} 字`);
      return;
    }
    if (form.categories.includes(category)) {
      toast.error("分类已存在");
      return;
    }
    if (form.categories.length >= TAG_MAX_COUNT) {
      toast.error(`最多添加 ${TAG_MAX_COUNT} 个分类`);
      return;
    }
    setForm({ ...form, categories: [...form.categories, category] });
    setCategoryDraft("");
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
          ext: form.ext.trim() || null,
          jar: form.jar.trim() || null,
          searchable: form.searchable,
          quickSearch: form.quickSearch,
          filterable: form.filterable,
          hide: form.hide,
          categories: form.categories,
          style: form.style.trim() || null,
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
      void loadTags();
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
    void loadTags();
  }

  /** 单站检测：完成后刷新列表并提示结果 */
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
        toast.error(body.error ?? "检测失败");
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

  /* ---------------- 批量操作 ---------------- */

  function toggleSelected(id: number, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedIds(new Set(items.map((site) => site.id)));
  }

  function invertSelectedVisible() {
    setSelectedIds((prev) => {
      const next = new Set<number>();
      for (const site of items) {
        if (!prev.has(site.id)) next.add(site.id);
      }
      return next;
    });
  }

  /** 批量检测：只对勾选的站点探测并刷新列表 */
  async function handleBatchCheck() {
    if (selectedIds.size === 0) return;
    setBatchBusy(true);
    try {
      const res = await fetch("/api/sites/batch/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selectedIds] }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        checked?: number;
        missing?: number;
        results?: Array<{ ok: boolean }>;
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "批量检测失败");
        return;
      }
      const okCount = (body.results ?? []).filter((r) => r.ok).length;
      const failedCount = (body.results ?? []).length - okCount;
      toast.success(
        `批量检测：${okCount}/${body.checked ?? 0} 可用` +
          (failedCount ? `，${failedCount} 个失效` : "") +
          (body.missing ? `，${body.missing} 个不存在` : ""),
      );
      await load();
    } finally {
      setBatchBusy(false);
    }
  }

  /** 批量删除：确认后调用批量端点 */
  async function handleBatchDelete() {
    if (selectedIds.size === 0) return;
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
        toast.error(body.error ?? "批量删除失败");
        return;
      }
      toast.success(`已删除 ${body.deleted ?? 0} 个站点` + (body.missing ? `，${body.missing} 个不存在` : ""));
      setBatchDeleteOpen(false);
      setSelectedIds(new Set());
      await load();
      void loadTags();
    } finally {
      setBatchBusy(false);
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
                variant="secondary"
                size="sm"
                disabled={batchBusy || selectedIds.size === 0}
                onClick={() => void handleBatchCheck()}
              >
                <Zap />
                批量检测
              </Button>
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
          <TagMultiFilter
            selected={selectedTags}
            options={tagOptions}
            onChange={(tags) => setSelectedTags(tags)}
          />
          <TypeTreeFilter
            selectedTypes={selectedTypes}
            selectedSpiderTypes={selectedSpiderTypes}
            onChange={(types, spiderTypes) => {
              setSelectedTypes(types);
              setSelectedSpiderTypes(spiderTypes);
            }}
          />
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
                {batchMode && <TableHead className="w-10">选择</TableHead>}
                <TableHead>名称</TableHead>
                <TableHead>类型</TableHead>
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
                        title="查看检测记录"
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
                          检测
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
        <DialogContent className="max-h-[85vh] overflow-y-auto">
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
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-ext">扩展参数（ext）</Label>
              <Textarea
                id="site-ext"
                placeholder="选填；透传给爬虫/解析接口，如 JSON 字符串或地址"
                rows={2}
                maxLength={2000}
                value={form.ext}
                onChange={(e) => setForm({ ...form, ext: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-jar">站点 jar（Java 爬虫源）</Label>
              <Input
                id="site-jar"
                placeholder="选填；如 https://example.com/spider.jar;md5;abc"
                maxLength={500}
                value={form.jar}
                onChange={(e) => setForm({ ...form, jar: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-style">展示风格（style）</Label>
              <Input
                id="site-style"
                placeholder="选填；如 list / poster"
                maxLength={100}
                value={form.style}
                onChange={(e) => setForm({ ...form, style: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-categories">分类白名单 / 重排序</Label>
              <div className="flex gap-2">
                <Input
                  id="site-categories"
                  placeholder="输入分类后回车，如：电影"
                  maxLength={TAG_MAX_LENGTH}
                  value={categoryDraft}
                  onChange={(e) => setCategoryDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCategory();
                    }
                  }}
                />
                <Button type="button" variant="secondary" onClick={addCategory}>
                  添加分类
                </Button>
              </div>
              {form.categories.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {form.categories.map((category) => (
                    <Badge key={category} variant="outline">
                      {category}
                      <button
                        type="button"
                        className="cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        aria-label={`移除分类 ${category}`}
                        onClick={() =>
                          setForm({
                            ...form,
                            categories: form.categories.filter((c) => c !== category),
                          })
                        }
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
              <p className="text-xs text-subtle">留空表示不限制分类；按输入顺序输出。</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["searchable", "参与全局搜索"],
                  ["quickSearch", "支持快速搜索"],
                  ["filterable", "支持分类筛选"],
                  ["hide", "多站点列表中隐藏"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={form[key] === 1}
                    onCheckedChange={(checked) =>
                      setForm({ ...form, [key]: checked === true ? 1 : 0 })
                    }
                    aria-label={label}
                  />
                  {label}
                </label>
              ))}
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
              删除后{deleteTarget ? `「${deleteTarget.name}」` : ""}的检测记录一并清除，且从所有方案成员中移除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete(deleteTarget!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 批量删除确认 */}
      <AlertDialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认批量删除？</AlertDialogTitle>
            <AlertDialogDescription>
              将删除已选的 {selectedIds.size} 个站点，检测记录与方案成员关系一并清理，且从所有方案中移除。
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

      {/* 检测记录 */}
      <Dialog open={recordsFor !== null} onOpenChange={(open) => !open && setRecordsFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{recordsFor ? `检测记录：${recordsFor.name}` : "检测记录"}</DialogTitle>
          </DialogHeader>
          {recordsLoading ? (
            <Spinner />
          ) : records.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">还没有检测记录</p>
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
