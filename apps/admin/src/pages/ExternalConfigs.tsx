import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Braces,
  ChevronDown,
  CircleAlert,
  Download,
  Info,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  TriangleAlert,
  Zap,
} from "lucide-react";
import JSONView from "@uiw/react-json-view";
import { lightTheme } from "@uiw/react-json-view/light";
import type {
  BatchSiteCheckResultItem,
  ExternalConfig,
  ParsedLiveEntry,
  ParsedParseEntry,
  ParsedSiteEntry,
  ParsedSpiderEntry,
} from "@tvbox-hub/shared";
import {
  PARSE_TYPES,
  PARSE_TYPE_LABELS,
  SITE_TYPES,
  SITE_TYPE_LABELS,
  SPIDER_TYPE_LABELS,
  SPIDER_TYPES,
  parseLooseJson,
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePagination, paginate } from "@/components/table-pagination";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { ExternalLink } from "@/components/external-link";

const URL_PATTERN = /^https?:\/\/.+/i;

/** 站点类型筛选项（与站点页一致） */
const SITE_TYPE_OPTIONS = SITE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${SITE_TYPE_LABELS[t]}`,
}));

/** 爬虫类型筛选项（与站点页一致） */
const SPIDER_TYPE_OPTIONS = SPIDER_TYPES.map((t) => ({
  value: t,
  label: SPIDER_TYPE_LABELS[t],
}));

/** 解析器类型筛选项 */
const PARSE_TYPE_OPTIONS = PARSE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${PARSE_TYPE_LABELS[t]}`,
}));

type PreviewEntry = ParsedSiteEntry & { existing: boolean };
type PreviewLive = ParsedLiveEntry & { groupExists: boolean };
type PreviewParse = ParsedParseEntry & { existing: boolean };
type PreviewSpider = ParsedSpiderEntry & { existing: boolean };

interface SourceFormState {
  name: string;
  url: string;
  remark: string;
}

const EMPTY_SOURCE_FORM: SourceFormState = { name: "", url: "", remark: "" };

/** 可折叠区块标题（票 23）：chevron 指示 + 条目数 + 已选数 */
function SectionHeader({
  label,
  count,
  selectedCount,
  open,
  onToggle,
}: {
  label: string;
  count: number;
  selectedCount: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex w-full cursor-pointer items-center gap-2 rounded-base px-2 py-1.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <ChevronDown
        className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")}
      />
      <span className="text-sm font-semibold text-muted-foreground">
        {label}（{count}）
      </span>
      <span className="ml-auto text-xs tabular-nums text-muted-foreground">已选 {selectedCount}</span>
    </button>
  );
}

/* ---------------- 解析导入子页（票 22：替代弹窗，全宽展示四区块：站点、直播、解析器、spider jar） ---------------- */

function ImportView({
  initialUrl,
  onBack,
  onSourcesChanged,
}: {
  initialUrl: string;
  onBack: () => void;
  onSourcesChanged: () => void;
}) {
  // 子页每次进入都是全新挂载，状态天然重置
  const [url, setUrl] = useState(initialUrl);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewEntry[] | null>(null);
  const [previewLives, setPreviewLives] = useState<PreviewLive[] | null>(null);
  const [previewParses, setPreviewParses] = useState<PreviewParse[] | null>(null);
  const [previewSpiders, setPreviewSpiders] = useState<PreviewSpider[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [via, setVia] = useState<string | null>(null);
  /** 本次解析抓取的配置原文，供可折叠 JSON 区块展示 */
  const [configText, setConfigText] = useState<string | null>(null);
  const [openConfigJson, setOpenConfigJson] = useState(false);
  /** 四类选中集合均按各自预览列表下标记录（编辑后仍保持勾选关系） */
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [selectedLives, setSelectedLives] = useState<Set<number>>(new Set());
  const [selectedParses, setSelectedParses] = useState<Set<number>>(new Set());
  const [selectedSpiders, setSelectedSpiders] = useState<Set<number>>(new Set());
  /** 站点级测活结果：下标 → 结果（临时展示，不落库） */
  const [checks, setChecks] = useState<Record<number, BatchSiteCheckResultItem>>({});
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingOne, setCheckingOne] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  /** 站点/解析器类型筛选（all = 全部），各自只作用于对应区块 */
  const [siteTypeFilter, setSiteTypeFilter] = useState("all");
  const [spiderTypeFilter, setSpiderTypeFilter] = useState("all");
  const [parseTypeFilter, setParseTypeFilter] = useState("all");
  /** 跳过条目默认折叠，避免大配置一次渲染上千条 */
  const [openWarnings, setOpenWarnings] = useState(false);
  /** 四个区块各自分页（客户端），共用每页条数 */
  const [previewPageSize, setPreviewPageSize] = useState(20);
  const [pageSites, setPageSites] = useState(1);
  const [pageLives, setPageLives] = useState(1);
  const [pageParses, setPageParses] = useState(1);
  const [pageSpiders, setPageSpiders] = useState(1);
  const [importing, setImporting] = useState(false);
  /** 批量导入模式：默认只读，点「批量导入」后才显示勾选框与导入操作 */
  const [selectMode, setSelectMode] = useState(false);
  /* 保存为外部源弹窗：地址行「保存」按钮触发 */
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveForm, setSaveForm] = useState<SourceFormState>(EMPTY_SOURCE_FORM);
  const [savingSource, setSavingSource] = useState(false);
  /* 四区块折叠状态（默认展开） */
  const [openSites, setOpenSites] = useState(true);
  const [openLives, setOpenLives] = useState(true);
  const [openParses, setOpenParses] = useState(true);
  const [openSpiders, setOpenSpiders] = useState(true);

  function toggleIn(setter: typeof setSelected, index: number, checked: boolean) {
    setter((prev) => {
      const next = new Set(prev);
      if (checked) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  function toggle(index: number, checked: boolean) {
    toggleIn(setSelected, index, checked);
  }

  /** 区块内的全选/反选按钮：只作用于本区块的可见条目 */
  function sectionSelectOps(
    visible: number[],
    setter: typeof setSelected,
  ) {
    if (!selectMode) return null;
    const invert = (prev: Set<number>) => {
      const next = new Set<number>();
      for (const i of visible) if (!prev.has(i)) next.add(i);
      return next;
    };
    return (
      <>
        <Button variant="secondary" size="sm" onClick={() => setter(new Set(visible))}>
          全选
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setter(invert)}>
          反选
        </Button>
      </>
    );
  }

  const visibleIndexes = (preview ?? []).map((_, i) => i).filter((i) => {
    const entry = preview![i]!;
    if (siteTypeFilter !== "all" && String(entry.type) !== siteTypeFilter) return false;
    if (spiderTypeFilter !== "all" && entry.spiderType !== spiderTypeFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return entry.name.toLowerCase().includes(q) || entry.api.toLowerCase().includes(q);
  });

  const visibleLiveIndexes = (previewLives ?? []).map((_, i) => i).filter((i) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const entry = previewLives![i]!;
    return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
  });

  const visibleParseIndexes = (previewParses ?? []).map((_, i) => i).filter((i) => {
    const entry = previewParses![i]!;
    if (parseTypeFilter !== "all" && String(entry.type) !== parseTypeFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
  });

  const visibleSpiderIndexes = (previewSpiders ?? []).map((_, i) => i).filter((i) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const entry = previewSpiders![i]!;
    return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
  });

  // 筛选条件变化时回到第一页（各区块独立分页）
  useEffect(() => {
    setPageSites(1);
    setPageLives(1);
    setPageParses(1);
    setPageSpiders(1);
  }, [search, siteTypeFilter, spiderTypeFilter, parseTypeFilter]);

  const pagedSites = paginate(visibleIndexes, pageSites, previewPageSize);
  const pagedLives = paginate(visibleLiveIndexes, pageLives, previewPageSize);
  const pagedParses = paginate(visibleParseIndexes, pageParses, previewPageSize);
  const pagedSpiders = paginate(visibleSpiderIndexes, pageSpiders, previewPageSize);

  function changePreviewPageSize(size: number) {
    setPreviewPageSize(size);
    setPageSites(1);
    setPageLives(1);
    setPageParses(1);
    setPageSpiders(1);
  }

  const totalSelected =
    selected.size + selectedLives.size + selectedParses.size + selectedSpiders.size;
  const totalEntries =
    (preview?.length ?? 0) +
    (previewLives?.length ?? 0) +
    (previewParses?.length ?? 0) +
    (previewSpiders?.length ?? 0);
  const hasAnyEntries = preview !== null && totalEntries > 0;

  /** 站点级批量测活：给定的预览下标集合（不落库，仅对话框内展示） */
  async function runChecks(indexes: number[], single?: number) {
    if (!preview || indexes.length === 0) return;
    if (single !== undefined) setCheckingOne(single);
    else setCheckingAll(true);
    try {
      const res = await fetch("/api/site-checks/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checks: indexes.map((i) => ({
            type: preview[i]!.type,
            api: preview[i]!.api,
            spiderType: preview[i]!.spiderType ?? null,
            host: preview[i]!.host ?? null,
          })),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        results?: BatchSiteCheckResultItem[];
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "测活失败");
        return;
      }
      setChecks((prev) => {
        const next = { ...prev };
        indexes.forEach((i, k) => {
          next[i] = body.results![k]!;
        });
        return next;
      });
      if (single === undefined) {
        const okCount = (body.results ?? []).filter((r) => r.ok).length;
        toast.success(`测活完成：${okCount}/${body.results?.length ?? 0} 可用`);
      }
    } finally {
      if (single !== undefined) setCheckingOne(null);
      else setCheckingAll(false);
    }
  }

  async function handleParse() {
    setParsing(true);
    setSelectMode(false);
    setParseError(null);
    setPreview(null);
    setPreviewLives(null);
    setPreviewParses(null);
    setPreviewSpiders(null);
    setSelected(new Set());
    setSelectedLives(new Set());
    setSelectedParses(new Set());
    setSelectedSpiders(new Set());
    setChecks({});
    setSiteTypeFilter("all");
    setSpiderTypeFilter("all");
    setOpenWarnings(false);
    setPageSites(1);
    setPageLives(1);
    setPageParses(1);
    setPageSpiders(1);
    try {
      const res = await fetch("/api/sites/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        sites?: Array<ParsedSiteEntry & { existing: boolean }>;
        lives?: Array<ParsedLiveEntry & { groupExists: boolean }>;
        parses?: Array<ParsedParseEntry & { existing: boolean }>;
        spiders?: Array<ParsedSpiderEntry & { existing: boolean }>;
        warnings?: string[];
        via?: string;
        text?: string;
        error?: string;
      };
      if (!res.ok) {
        setParseError(body.error ?? `解析失败（HTTP ${res.status}）`);
        return;
      }
      const sites = body.sites ?? [];
      const lives = body.lives ?? [];
      const parseEntries = body.parses ?? [];
      const spiderEntries = body.spiders ?? [];
      setPreview(sites);
      setPreviewLives(lives);
      setPreviewParses(parseEntries);
      setPreviewSpiders(spiderEntries);
      setWarnings(body.warnings ?? []);
      setVia(body.via ?? null);
      setConfigText(body.text ?? null);
      setOpenConfigJson(false);
      // 默认全部不勾选：进入批量导入模式后再逐项选择
      setSelected(new Set());
      setSelectedLives(new Set());
      setSelectedParses(new Set());
      setSelectedSpiders(new Set());
    } finally {
      setParsing(false);
    }
  }

  async function handleImport() {
    const pickedSites = [...selected];
    const pickedLives = [...selectedLives];
    const pickedParses = [...selectedParses];
    const pickedSpiders = [...selectedSpiders];
    if (totalSelected === 0) {
      toast.warning("请至少选择一个要导入的条目");
      return;
    }
    setImporting(true);
    try {
      const res = await fetch("/api/sites/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // 已存在且被勾选 = 覆盖更新（更新名称/类型，标签与测活历史保留）
          ...(pickedSites.length
            ? { sites: pickedSites.map((i) => ({ ...preview![i]!, overwrite: preview![i]!.existing })) }
            : {}),
          ...(pickedLives.length ? { lives: pickedLives.map((i) => previewLives![i]!) } : {}),
          ...(pickedParses.length
            ? {
                parses: pickedParses.map((i) => ({
                  ...previewParses![i]!,
                  overwrite: previewParses![i]!.existing,
                })),
              }
            : {}),
          ...(pickedSpiders.length
            ? {
                spiders: pickedSpiders.map((i) => ({
                  ...previewSpiders![i]!,
                  overwrite: previewSpiders![i]!.existing,
                })),
              }
            : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        imported?: number;
        updated?: number;
        livesImported?: number;
        parsesImported?: number;
        parsesUpdated?: number;
        spidersImported?: number;
        spidersUpdated?: number;
        skipped?: string[];
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "导入失败");
        return;
      }
      const parts: string[] = [];
      if (body.imported) parts.push(`站点 ${body.imported}`);
      if (body.updated) parts.push(`更新站点 ${body.updated}`);
      if (body.livesImported) parts.push(`直播分组 ${body.livesImported}`);
      if (body.parsesImported) parts.push(`解析器 ${body.parsesImported}`);
      if (body.parsesUpdated) parts.push(`更新解析器 ${body.parsesUpdated}`);
      if (body.spidersImported) parts.push(`Spider jar ${body.spidersImported}`);
      if (body.spidersUpdated) parts.push(`更新 Spider jar ${body.spidersUpdated}`);
      toast.success(
        `已导入 ${parts.join("、") || "0 个条目"}` +
          (body.skipped?.length ? `；跳过 ${body.skipped.length} 个重复/无效条目` : "") +
          "；已刷新解析结果，可继续勾选",
      );
      // 留在解析页：重新解析以刷新「已存在」标记与条目名称，并清空勾选
      await handleParse();
    } finally {
      setImporting(false);
    }
  }

  /** 地址行「保存」按钮：带出当前地址，打开保存弹窗 */
  function openSaveSource() {
    setSaveForm({ name: "", url: url.trim(), remark: "" });
    setSaveOpen(true);
  }

  /** 保存为外部源（可选动作：不保存也可直接解析导入） */
  async function handleSaveSource(e: React.FormEvent) {
    e.preventDefault();
    if (!saveForm.name.trim() || !URL_PATTERN.test(saveForm.url.trim())) {
      toast.error("名称不能为空，地址必须是 http(s):// 开头的 URL");
      return;
    }
    setSavingSource(true);
    try {
      const res = await fetch("/api/external-configs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: saveForm.name.trim(),
          url: saveForm.url.trim(),
          remark: saveForm.remark.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? "保存失败");
        return;
      }
      toast.success("已保存为外部源");
      setSaveOpen(false);
      setSaveForm(EMPTY_SOURCE_FORM);
      onSourcesChanged();
    } finally {
      setSavingSource(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>从配置导入</CardTitle>
        <Button variant="secondary" onClick={onBack}>
          返回列表
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex gap-2">
          <Input
            placeholder="粘贴 TVBox 配置地址（https://…/config.json）"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void handleParse()}
          />
          <Button disabled={parsing || !url.trim()} onClick={() => void handleParse()}>
            解析
          </Button>
          <Button variant="secondary" disabled={!url.trim()} onClick={openSaveSource}>
            <Save />
            保存
          </Button>
        </div>
        {parseError && (
          <Alert variant="danger">
            <CircleAlert />
            <AlertDescription>{parseError}</AlertDescription>
          </Alert>
        )}
        {via && via !== "直连" && (
          <Alert variant="info">
            <Info />
            <AlertDescription>直连失败，已通过 {via} 抓取</AlertDescription>
          </Alert>
        )}
        {parsing && <Spinner text="正在抓取并解析配置…" />}
        {warnings.length > 0 && (
          <Alert variant="warning">
            <TriangleAlert />
            <div className="min-w-0 flex-1">
              <button
                type="button"
                aria-expanded={openWarnings}
                onClick={() => setOpenWarnings((o) => !o)}
                className="flex w-full cursor-pointer items-center gap-2 text-left"
              >
                <span className="font-medium">已跳过 {warnings.length} 条</span>
                <ChevronDown
                  className={cn(
                    "ml-auto size-4 shrink-0 transition-transform",
                    !openWarnings && "-rotate-90",
                  )}
                />
              </button>
              {openWarnings && (
                <ul className="mt-1 max-h-60 list-disc overflow-auto pl-4">
                  {warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          </Alert>
        )}
        {/* 配置原文：可展开收起查看（JSON 树，非 JSON 回退原文） */}
        {configText !== null && (
          <section className="rounded-base border border-border">
            <button
              type="button"
              aria-expanded={openConfigJson}
              onClick={() => setOpenConfigJson((o) => !o)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-base px-3 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ChevronDown
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform",
                  !openConfigJson && "-rotate-90",
                )}
              />
              <span className="text-sm font-semibold text-muted-foreground">配置原文</span>
              <span className="ml-auto text-xs text-subtle">本次解析抓取，可展开查看</span>
            </button>
            {openConfigJson &&
              (() => {
                try {
                  const parsed = parseLooseJson(configText) as object;
                  return (
                    <div
                      data-testid="parse-config-json"
                      className="max-h-[26rem] overflow-auto rounded-base bg-muted p-4 text-xs"
                    >
                      <JSONView
                        value={parsed}
                        displayDataTypes={false}
                        shortenTextAfterLength={80}
                        style={{ ...lightTheme, backgroundColor: "transparent", fontSize: 12 }}
                      />
                    </div>
                  );
                } catch {
                  return (
                    <pre
                      data-testid="parse-config-json"
                      className="max-h-[26rem] overflow-auto rounded-base bg-muted p-4 font-mono text-xs leading-relaxed"
                    >
                      {configText.slice(0, 20_000)}
                    </pre>
                  );
                }
              })()}
          </section>
        )}
        {!hasAnyEntries && preview !== null && !parsing && (
          <Alert variant="info">
            <Info />
            <AlertDescription>配置中没有可导入的条目</AlertDescription>
          </Alert>
        )}
        {hasAnyEntries && (
          <>
            {/* 全局工具行：搜索 + 批量导入开关 + 已选统计；类型筛选与各区块操作按钮放进对应模块 */}
            <div className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="按名称或地址过滤"
                className="w-56"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {selectMode ? (
                <>
                  <Button variant="ghost" size="sm" onClick={() => setSelectMode(false)}>
                    取消勾选
                  </Button>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    已选 {totalSelected}/{totalEntries}
                  </span>
                  <Button
                    size="sm"
                    className="ml-auto"
                    disabled={importing || totalSelected === 0}
                    onClick={() => void handleImport()}
                  >
                    导入所选（{totalSelected}）
                  </Button>
                </>
              ) : (
                <Button size="sm" onClick={() => setSelectMode(true)}>
                  批量导入
                </Button>
              )}
            </div>
            <div className="flex flex-col gap-3">
              {/* 站点区块（只读 + 可折叠） */}
              {preview!.length > 0 && (
                <section className="rounded-base border border-border">
                  <SectionHeader
                    label="站点"
                    count={preview!.length}
                    selectedCount={selected.size}
                    open={openSites}
                    onToggle={() => setOpenSites((o) => !o)}
                  />
                  {openSites && (
                    <div className="border-t border-border">
                      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                        <Select value={siteTypeFilter} onValueChange={setSiteTypeFilter}>
                          <SelectTrigger className="w-40" aria-label="站点类型筛选">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">全部站点类型</SelectItem>
                            {SITE_TYPE_OPTIONS.map((o) => (
                              <SelectItem key={o.value} value={o.value}>
                                {o.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select value={spiderTypeFilter} onValueChange={setSpiderTypeFilter}>
                          <SelectTrigger className="w-40" aria-label="爬虫类型筛选">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">全部爬虫类型</SelectItem>
                            {SPIDER_TYPE_OPTIONS.map((o) => (
                              <SelectItem key={o.value} value={o.value}>
                                {o.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {sectionSelectOps(visibleIndexes, setSelected)}
                        {preview!.length > 0 && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={checkingAll}
                            onClick={() => void runChecks(preview!.map((_, i) => i))}
                          >
                            <Zap />
                            站点测活
                          </Button>
                        )}
                      </div>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            {selectMode && <TableHead className="w-10">选择</TableHead>}
                            <TableHead>名称</TableHead>
                            <TableHead>类型</TableHead>
                            <TableHead>爬虫类型</TableHead>
                            <TableHead>接口地址</TableHead>
                            <TableHead>资源站 Host</TableHead>
                            <TableHead>标记</TableHead>
                            <TableHead className="w-16">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pagedSites.items.map((index) => {
                            const entry = preview![index]!;
                            const check = checks[index];
                            return (
                              <TableRow key={index}>
                                {selectMode && (
                                  <TableCell>
                                    <Checkbox
                                      checked={selected.has(index)}
                                      onCheckedChange={(checked) => toggle(index, checked === true)}
                                      aria-label={`选择 ${entry.name}`}
                                    />
                                  </TableCell>
                                )}
                                <TableCell className="max-w-44 truncate font-medium">
                                  {entry.name}
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline">
                                    {entry.type} · {SITE_TYPE_LABELS[entry.type]}
                                  </Badge>
                                </TableCell>
                                <TableCell>
                                  {entry.type === 3 ? (
                                    <Badge variant="primary">
                                      {entry.spiderType
                                        ? SPIDER_TYPE_LABELS[entry.spiderType]
                                        : "未分类"}
                                    </Badge>
                                  ) : (
                                    <span className="text-subtle">-</span>
                                  )}
                                </TableCell>
                                <TableCell className="max-w-80 font-mono text-xs text-muted-foreground">
                                  <div className="truncate">
                                    {/^https?:\/\//i.test(entry.api) ? (
                                      <ExternalLink
                                        href={entry.api}
                                        className="text-muted-foreground"
                                      />
                                    ) : (
                                      entry.api
                                    )}
                                  </div>
                                  {entry.spiderType === "java" && (
                                    <div className="truncate text-subtle">
                                      {entry.jarUrl ? (
                                        <>
                                          JAR:{" "}
                                          <ExternalLink href={entry.jarUrl} className="text-subtle" />
                                        </>
                                      ) : (
                                        "JAR: 未指定"
                                      )}
                                    </div>
                                  )}
                                </TableCell>
                                <TableCell
                                  className="max-w-40 truncate font-mono text-xs text-muted-foreground"
                                  title={
                                    entry.host ? "spider 实际抓取的资源站地址" : "jar 类型或未解析到资源站地址"
                                  }
                                >
                                  {entry.host ? (
                                    <ExternalLink
                                      href={`https://${entry.host}`}
                                      className="text-muted-foreground"
                                    >
                                      {entry.host}
                                    </ExternalLink>
                                  ) : (
                                    <span className="text-subtle">-</span>
                                  )}
                                </TableCell>
                                <TableCell>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {entry.existing && (
                                      <Badge variant="warning">已存在 · 勾选后覆盖更新</Badge>
                                    )}
                                    {check &&
                                      (check.ok ? (
                                        <Badge variant="ok">可用 {check.latencyMs}ms</Badge>
                                      ) : (
                                        <Badge variant="danger" title={check.reason ?? undefined}>
                                          失效：{check.reason}
                                        </Badge>
                                      ))}
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <Button
                                    variant="link"
                                    size="sm"
                                    disabled={checkingOne === index}
                                    onClick={() => void runChecks([index], index)}
                                  >
                                    测活
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                      <TablePagination
                        className="border-t border-border px-3 py-2"
                        total={visibleIndexes.length}
                        page={pageSites}
                        pageSize={previewPageSize}
                        onPageChange={setPageSites}
                        onPageSizeChange={changePreviewPageSize}
                      />
                    </div>
                  )}
                </section>
              )}
              {/* 直播区块（只读 + 可折叠）：一条 = 一个分组 + 一条频道（TXT 源地址） */}
              {previewLives!.length > 0 && (
                <section className="rounded-base border border-border">
                  <SectionHeader
                    label="直播"
                    count={previewLives!.length}
                    selectedCount={selectedLives.size}
                    open={openLives}
                    onToggle={() => setOpenLives((o) => !o)}
                  />
                  {openLives && (
                    <div className="border-t border-border">
                      {selectMode && (
                        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                          {sectionSelectOps(visibleLiveIndexes, setSelectedLives)}
                        </div>
                      )}
                      <p className="px-3 pt-2 text-xs text-subtle">
                        每条落为一个分组 + 一条频道；频道展开用「直播源」页 TXT 导入
                      </p>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            {selectMode && <TableHead className="w-10">选择</TableHead>}
                            <TableHead>分组名</TableHead>
                            <TableHead>源地址</TableHead>
                            <TableHead>标记</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pagedLives.items.map((index) => {
                            const entry = previewLives![index]!;
                            return (
                              <TableRow key={index}>
                                {selectMode && (
                                  <TableCell>
                                    <Checkbox
                                      checked={selectedLives.has(index)}
                                      onCheckedChange={(checked) =>
                                        toggleIn(setSelectedLives, index, checked === true)
                                      }
                                      aria-label={`选择直播 ${entry.name}`}
                                    />
                                  </TableCell>
                                )}
                                <TableCell className="max-w-44 truncate font-medium">
                                  {entry.name}
                                </TableCell>
                                <TableCell className="max-w-80 truncate font-mono text-xs text-muted-foreground">
                                  <ExternalLink href={entry.url} className="text-muted-foreground" />
                                </TableCell>
                                <TableCell>
                                  {entry.groupExists && (
                                    <Badge variant="warning">同名分组已存在 · 导入将并入该组</Badge>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                      <TablePagination
                        className="border-t border-border px-3 py-2"
                        total={visibleLiveIndexes.length}
                        page={pageLives}
                        pageSize={previewPageSize}
                        onPageChange={setPageLives}
                        onPageSizeChange={changePreviewPageSize}
                      />
                    </div>
                  )}
                </section>
              )}
              {/* 解析器区块（只读 + 可折叠） */}
              {previewParses!.length > 0 && (
                <section className="rounded-base border border-border">
                  <SectionHeader
                    label="解析器"
                    count={previewParses!.length}
                    selectedCount={selectedParses.size}
                    open={openParses}
                    onToggle={() => setOpenParses((o) => !o)}
                  />
                  {openParses && (
                    <div className="border-t border-border">
                      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                        <Select value={parseTypeFilter} onValueChange={setParseTypeFilter}>
                          <SelectTrigger className="w-40" aria-label="解析器类型筛选">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">全部解析器类型</SelectItem>
                            {PARSE_TYPE_OPTIONS.map((o) => (
                              <SelectItem key={o.value} value={o.value}>
                                {o.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {sectionSelectOps(visibleParseIndexes, setSelectedParses)}
                      </div>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            {selectMode && <TableHead className="w-10">选择</TableHead>}
                            <TableHead>名称</TableHead>
                            <TableHead>类型</TableHead>
                            <TableHead>地址</TableHead>
                            <TableHead>标记</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pagedParses.items.map((index) => {
                            const entry = previewParses![index]!;
                            return (
                              <TableRow key={index}>
                                {selectMode && (
                                  <TableCell>
                                    <Checkbox
                                      checked={selectedParses.has(index)}
                                      onCheckedChange={(checked) =>
                                        toggleIn(setSelectedParses, index, checked === true)
                                      }
                                      aria-label={`选择解析器 ${entry.name}`}
                                    />
                                  </TableCell>
                                )}
                                <TableCell className="max-w-44 truncate font-medium">
                                  {entry.name}
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline">
                                    {entry.type} · {PARSE_TYPE_LABELS[entry.type]}
                                  </Badge>
                                </TableCell>
                                <TableCell className="max-w-72 truncate font-mono text-xs text-muted-foreground">
                                  <ExternalLink href={entry.url} className="text-muted-foreground" />
                                </TableCell>
                                <TableCell>
                                  {entry.existing && (
                                    <Badge variant="warning">已存在 · 勾选后覆盖更新</Badge>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                      <TablePagination
                        className="border-t border-border px-3 py-2"
                        total={visibleParseIndexes.length}
                        page={pageParses}
                        pageSize={previewPageSize}
                        onPageChange={setPageParses}
                        onPageSizeChange={changePreviewPageSize}
                      />
                    </div>
                  )}
                </section>
              )}
              {/* spider jar 区块（票 25，只读 + 可折叠） */}
              {previewSpiders!.length > 0 && (
                <section className="rounded-base border border-border">
                  <SectionHeader
                    label="Spider jar"
                    count={previewSpiders!.length}
                    selectedCount={selectedSpiders.size}
                    open={openSpiders}
                    onToggle={() => setOpenSpiders((o) => !o)}
                  />
                  {openSpiders && (
                    <div className="border-t border-border">
                      {selectMode && (
                        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                          {sectionSelectOps(visibleSpiderIndexes, setSelectedSpiders)}
                        </div>
                      )}
                      <Table>
                        <TableHeader>
                          <TableRow>
                            {selectMode && <TableHead className="w-10">选择</TableHead>}
                            <TableHead>名称</TableHead>
                            <TableHead>来源</TableHead>
                            <TableHead>地址</TableHead>
                            <TableHead>标记</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pagedSpiders.items.map((index) => {
                            const entry = previewSpiders![index]!;
                            return (
                              <TableRow key={index}>
                                {selectMode && (
                                  <TableCell>
                                    <Checkbox
                                      checked={selectedSpiders.has(index)}
                                      onCheckedChange={(checked) =>
                                        toggleIn(setSelectedSpiders, index, checked === true)
                                      }
                                      aria-label={`选择 spider ${entry.name}`}
                                    />
                                  </TableCell>
                                )}
                                <TableCell className="max-w-44 truncate font-medium">
                                  {entry.name}
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline">
                                    {entry.source === "site"
                                      ? `站点${entry.detail ? ` · ${entry.detail}` : ""}`
                                      : entry.source === "live"
                                        ? `直播${entry.detail ? ` · ${entry.detail}` : ""}`
                                        : "顶层 spider"}
                                  </Badge>
                                </TableCell>
                                <TableCell className="max-w-72 truncate font-mono text-xs text-muted-foreground">
                                  <ExternalLink href={entry.url} className="text-muted-foreground" />
                                </TableCell>
                                <TableCell>
                                  {entry.existing && (
                                    <Badge variant="warning">已存在 · 勾选后覆盖更新</Badge>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                      <TablePagination
                        className="border-t border-border px-3 py-2"
                        total={visibleSpiderIndexes.length}
                        page={pageSpiders}
                        pageSize={previewPageSize}
                        onPageChange={setPageSpiders}
                        onPageSizeChange={changePreviewPageSize}
                      />
                    </div>
                  )}
                </section>
              )}
            </div>
          </>
        )}
      </CardContent>

      {/* 保存为外部源弹窗 */}
      <Dialog
        open={saveOpen}
        onOpenChange={(open) => {
          setSaveOpen(open);
          if (!open) setSaveForm(EMPTY_SOURCE_FORM);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>保存为外部源</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveSource} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="import-save-name">名称</Label>
              <Input
                id="import-save-name"
                placeholder="如：儿童模式源"
                maxLength={50}
                value={saveForm.name}
                onChange={(e) => setSaveForm({ ...saveForm, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="import-save-url">配置地址</Label>
              <Input
                id="import-save-url"
                placeholder="https://example.com/config.json"
                value={saveForm.url}
                onChange={(e) => setSaveForm({ ...saveForm, url: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="import-save-remark">备注</Label>
              <Input
                id="import-save-remark"
                placeholder="选填"
                maxLength={200}
                value={saveForm.remark}
                onChange={(e) => setSaveForm({ ...saveForm, remark: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setSaveOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={savingSource}>
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/* ---------------- 外部配置源页 ---------------- */

export default function ExternalConfigs() {
  const [items, setItems] = useState<ExternalConfig[]>([]);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExternalConfig | null>(null);
  const [form, setForm] = useState<SourceFormState>(EMPTY_SOURCE_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExternalConfig | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);

  /* 查看 JSON 弹窗：读取最近一次拉取快照，可确认后重新拉取 */
  const [jsonTarget, setJsonTarget] = useState<ExternalConfig | null>(null);
  const [jsonText, setJsonText] = useState<string | null>(null);
  const [jsonVia, setJsonVia] = useState<string | null>(null);
  const [jsonFetchedAt, setJsonFetchedAt] = useState<string | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [jsonLoading, setJsonLoading] = useState(false);
  const [jsonRefreshOpen, setJsonRefreshOpen] = useState(false);

  /* 解析导入子页：非 null 时整页渲染导入视图；"" = 从地址解析（不保存直接用），有值 = 从记录解析 */
  const [importView, setImportView] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/external-configs");
    if (res.ok) {
      const body = (await res.json()) as { items: ExternalConfig[] };
      setItems(body.items);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_SOURCE_FORM);
    setFormOpen(true);
  }

  function openEdit(rec: ExternalConfig) {
    setEditing(rec);
    setForm({ name: rec.name, url: rec.url, remark: rec.remark ?? "" });
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !URL_PATTERN.test(form.url.trim())) {
      toast.error("名称不能为空，地址必须是 http(s):// 开头的 URL");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/external-configs/${editing.id}` : "/api/external-configs", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          url: form.url.trim(),
          remark: form.remark.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? "保存失败");
        return;
      }
      toast.success(editing ? "外部源已更新" : "外部源已添加");
      setFormOpen(false);
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(rec: ExternalConfig) {
    const res = await fetch(`/api/external-configs/${rec.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("删除失败");
      return;
    }
    toast.success("外部源已删除");
    await load();
  }

  /* ---------------- 查看 JSON：读取最近拉取快照 + 确认后重新拉取 ---------------- */

  /** 读取已保存的最近一次拉取快照（不访问网络） */
  async function openJson(rec: ExternalConfig) {
    setJsonTarget(rec);
    setJsonText(null);
    setJsonVia(null);
    setJsonFetchedAt(null);
    setJsonError(null);
    setJsonLoading(true);
    try {
      const res = await fetch(`/api/external-configs/${rec.id}/raw`);
      const body = (await res.json().catch(() => ({}))) as {
        text?: string | null;
        via?: string | null;
        fetchedAt?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setJsonError(body.error ?? `读取失败（HTTP ${res.status}）`);
        return;
      }
      setJsonText(body.text ?? null);
      setJsonVia(body.via ?? null);
      setJsonFetchedAt(body.fetchedAt ?? null);
    } finally {
      setJsonLoading(false);
    }
  }

  /** 重新拉取配置原文并覆盖快照（先弹确认框再调用） */
  async function refreshJson() {
    if (!jsonTarget) return;
    setJsonRefreshOpen(false);
    setJsonError(null);
    setJsonLoading(true);
    try {
      const res = await fetch(`/api/external-configs/${jsonTarget.id}/raw`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        text?: string;
        via?: string;
        fetchedAt?: string;
        error?: string;
      };
      if (!res.ok) {
        setJsonError(body.error ?? `抓取失败（HTTP ${res.status}）`);
        return;
      }
      setJsonText(body.text ?? "");
      setJsonVia(body.via ?? null);
      setJsonFetchedAt(body.fetchedAt ?? null);
      toast.success("已重新拉取并更新配置原文");
      await load();
    } finally {
      setJsonLoading(false);
    }
  }

  /** 地址级测活：写回记录并刷新行 */
  async function handleCheck(rec: ExternalConfig) {
    setCheckingId(rec.id);
    try {
      const res = await fetch(`/api/external-configs/${rec.id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        siteCount?: number | null;
        reason?: string | null;
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "测活失败");
        return;
      }
      if (body.ok) {
        toast.success(`${rec.name}：可达，解析出 ${body.siteCount ?? 0} 个站点`);
      } else {
        toast.warning(`${rec.name}：失败（${body.reason ?? "未知原因"}）`);
      }
      await load();
    } finally {
      setCheckingId(null);
    }
  }

  function renderLastCheck(rec: ExternalConfig) {
    if (rec.lastCheckStatus === "unknown") {
      return <span className="text-xs text-subtle">未测</span>;
    }
    const time = rec.lastCheckedAt
      ? new Date(rec.lastCheckedAt).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" })
      : "";
    if (rec.lastCheckStatus === "ok") {
      return (
        <div className="flex flex-col gap-0.5">
          <Badge variant="ok" className="w-fit">可达</Badge>
          <span className="text-xs text-muted-foreground">
            解析出 {rec.lastCheckSiteCount ?? 0} 个站点 · {time}
          </span>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-0.5">
        <Badge variant="danger" className="w-fit">失败</Badge>
        <span className="max-w-56 truncate text-xs text-muted-foreground" title={rec.lastCheckReason ?? ""}>
          {rec.lastCheckReason ?? ""} · {time}
        </span>
      </div>
    );
  }

  /* 解析导入子页（整页替换列表视图） */
  if (importView !== null) {
    return (
      <ImportView
        initialUrl={importView}
        onBack={() => setImportView(null)}
        onSourcesChanged={() => void load()}
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>外部配置源</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setImportView("")}>
            <Download />
            从地址解析
          </Button>
          <Button onClick={openCreate}>
            <Plus />
            新增外部源
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-xs text-subtle">
          外部源是保存起来的 TVBox 配置地址收藏夹：随时回来测活、解析、挑站点导入；不被配置方案引用。
        </p>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            还没有外部源——点右上角「新增外部源」，或直接「从地址解析」用完即走
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>配置地址</TableHead>
                <TableHead>备注</TableHead>
                <TableHead>最近测活</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((rec) => (
                <TableRow key={rec.id}>
                  <TableCell className="max-w-40 truncate font-medium">{rec.name}</TableCell>
                  <TableCell className="max-w-72 truncate font-mono text-xs text-muted-foreground">
                    <ExternalLink href={rec.url} className="text-muted-foreground" />
                  </TableCell>
                  <TableCell className="max-w-32 truncate text-muted-foreground">
                    {rec.remark ?? "-"}
                  </TableCell>
                  <TableCell>{renderLastCheck(rec)}</TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      <Button
                        variant="link"
                        size="sm"
                        aria-label={`查看 ${rec.name} 的配置 JSON`}
                        disabled={jsonLoading && jsonTarget?.id === rec.id}
                        onClick={() => void openJson(rec)}
                      >
                        <Braces />
                        查看 JSON
                      </Button>
                      <Button
                        variant="link"
                        size="sm"
                        disabled={checkingId === rec.id}
                        onClick={() => void handleCheck(rec)}
                      >
                        <RefreshCw />
                        测活
                      </Button>
                      <Button variant="link" size="sm" onClick={() => setImportView(rec.url)}>
                        解析
                      </Button>
                      <Button variant="link" size="sm" onClick={() => openEdit(rec)}>
                        编辑
                      </Button>
                      <Button variant="link-danger" size="sm" onClick={() => setDeleteTarget(rec)}>
                        <Trash2 />
                        删除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {items.length > 0 && <p className="mt-2 text-xs text-subtle">共 {items.length} 个外部源</p>}
      </CardContent>

      {/* 新增 / 编辑弹窗 */}
      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑外部源" : "新增外部源"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ext-name">名称</Label>
              <Input
                id="ext-name"
                placeholder="如：儿童模式源"
                maxLength={50}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ext-url">配置地址</Label>
              <Input
                id="ext-url"
                placeholder="https://example.com/config.json"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ext-remark">备注</Label>
              <Input
                id="ext-remark"
                placeholder="选填"
                maxLength={200}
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

      {/* 查看 JSON 弹窗（票 26）：JSON 配置用树查看器，非 JSON（如直播 TXT）回退原文 */}
      <Dialog open={jsonTarget !== null} onOpenChange={(open) => !open && setJsonTarget(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>配置 JSON：{jsonTarget?.name}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-base bg-muted px-2.5 py-1.5 font-mono text-xs">
                {jsonTarget && <ExternalLink href={jsonTarget.url} />}
              </code>
              {jsonVia && (
                <Badge variant="outline" className="shrink-0">
                  来源：{jsonVia}
                </Badge>
              )}
              <Button
                variant="secondary"
                size="sm"
                className="shrink-0"
                disabled={jsonLoading}
                onClick={() => setJsonRefreshOpen(true)}
              >
                <RefreshCw />
                {jsonText === null ? "拉取配置" : "重新拉取"}
              </Button>
            </div>
            {jsonFetchedAt && (
              <p className="text-xs text-subtle">
                最近拉取：{new Date(jsonFetchedAt).toLocaleString("zh-CN")}
              </p>
            )}
            {jsonLoading && <Spinner text="正在处理配置…" />}
            {jsonError && <p className="text-xs text-danger">{jsonError}</p>}
            {!jsonLoading && jsonText === null && !jsonError && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                还没有拉取过配置原文，点「拉取配置」获取并保存最近一次结果
              </p>
            )}
            {jsonText !== null &&
              (() => {
                try {
                  const parsed = parseLooseJson(jsonText) as object;
                  return (
                    <div
                      data-testid="config-json"
                      className="max-h-[26rem] overflow-auto rounded-base bg-muted p-4 text-xs"
                    >
                      <JSONView
                        value={parsed}
                        displayDataTypes={false}
                        shortenTextAfterLength={80}
                        style={{ ...lightTheme, backgroundColor: "transparent", fontSize: 12 }}
                      />
                    </div>
                  );
                } catch {
                  return (
                    <pre className="max-h-[26rem] overflow-auto rounded-base bg-muted p-4 font-mono text-xs leading-relaxed">
                      {jsonText.slice(0, 20_000)}
                    </pre>
                  );
                }
              })()}
          </div>
        </DialogContent>
      </Dialog>

      {/* 重新拉取确认：覆盖最近一次拉取快照（票：更新前需用户确认） */}
      <AlertDialog open={jsonRefreshOpen} onOpenChange={setJsonRefreshOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>重新拉取配置原文？</AlertDialogTitle>
            <AlertDialogDescription>
              将按「{jsonTarget?.name}」的地址重新抓取配置，并覆盖已保存的最近一次拉取结果。此操作不会改动已导入的站点。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void refreshJson()}>确认拉取</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该外部源？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后「{deleteTarget?.name}」不再出现在列表中；已导入的站点不受影响。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete(deleteTarget!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
