import { useEffect, useMemo, useState } from "react";
import { notify } from "@/components/common";
import JSONView from "@uiw/react-json-view";
import { lightTheme } from "@uiw/react-json-view/light";
import { Activity, ChevronDown, FileJson, Info, TriangleAlert, Zap } from "lucide-react";
import type {
  BatchSiteCheckResultItem,
  ParsedLiveEntry,
  ParsedLiveGroup,
  ParsedParseEntry,
  ParsedSiteEntry,
  ParsedSpiderEntry,
  SpiderType,
} from "@tvbox-hub/shared";
import {
  JAR_LINK_SYMBOL,
  PARSE_TYPES,
  PARSE_TYPE_LABELS,
  SITE_TYPE_LABELS,
  SPIDER_TYPE_SHORT_LABELS,
  joinGroupName,
  parseLooseJson,
} from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import { cn } from "@/lib/utils";

/** 解析条目上的库内状态标记：解析页由 preview 端点带出；详情快照解析时缺省 */
export type PreviewEntry = ParsedSiteEntry & {
  existing?: boolean;
  siteId?: number | null;
  siteName?: string | null;
};
export type PreviewLive = ParsedLiveEntry & { sourceExists?: boolean };
export type PreviewLiveGroup = ParsedLiveGroup & { groupExists?: boolean };
export type PreviewParse = ParsedParseEntry & { existing?: boolean };
export type PreviewSpider = ParsedSpiderEntry & { existing?: boolean };

/** 从 Jar 包地址派生展示用的文件名（去 query/hash，取路径末段） */
function jarNameFromUrl(url: string): string {
  const clean = url.split(/[?#]/)[0] ?? "";
  return clean.split("/").filter(Boolean).pop() || "spider.jar";
}

export interface ParsedSelection {
  sites: number[];
  lives: number[];
  builtinLiveGroups: number[];
  parses: number[];
  spiders: number[];
  /** 用户在检测后选定、需覆盖解析结果的目标资源站 host（按下标索引） */
  hostOverrides?: Record<number, string>;
}

export interface ParsedSets {
  sites: PreviewEntry[];
  lives: PreviewLive[];
  builtinLiveGroups: PreviewLiveGroup[];
  parses: PreviewParse[];
  spiders: PreviewSpider[];
}

/** 把勾选项提交到导入端点；解析页与详情页共用，错误以异常抛出由调用方提示 */
export async function submitParsedImport(
  selection: ParsedSelection,
  sets: ParsedSets,
): Promise<{ error?: string }> {
  const res = await fetch("/api/sites/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(selection.sites.length
        ? {
            sites: selection.sites.map((i) => ({
              ...sets.sites[i]!,
              ...(selection.hostOverrides?.[i] ? { host: selection.hostOverrides[i] } : {}),
            })),
          }
        : {}),
      ...(selection.lives.length ? { lives: selection.lives.map((i) => sets.lives[i]!) } : {}),
      ...(selection.builtinLiveGroups?.length
        ? {
            builtinLiveGroups: selection.builtinLiveGroups.map((i) => sets.builtinLiveGroups[i]!),
          }
        : {}),
      ...(selection.parses.length
        ? {
            parses: selection.parses.map((i) => ({
              ...sets.parses[i]!,
              overwrite: sets.parses[i]!.existing,
            })),
          }
        : {}),
      ...(selection.spiders.length
        ? {
            spiders: selection.spiders.map((i) => ({
              ...sets.spiders[i]!,
              overwrite: sets.spiders[i]!.existing,
            })),
          }
        : {}),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? "导入失败");
  return body;
}

const PARSE_TYPE_OPTIONS = PARSE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${PARSE_TYPE_LABELS[t]}`,
}));

/** 可折叠区块标题：chevron 指示 + 条目数 + 已选数 */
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

function toggleIn(setter: React.Dispatch<React.SetStateAction<Set<number>>>, index: number, checked: boolean) {
  setter((prev) => {
    const next = new Set(prev);
    if (checked) next.add(index);
    else next.delete(index);
    return next;
  });
}

/**
 * 解析结果四区块 + 跳过条目：站点/直播/解析器/Spider jar 的展示与批量勾选、筛选、
 * 站点检测、分页，以及全局「批量导入 / 导入所选」。解析页与详情页共用。
 */
export function ParsedBlocks({
  sites,
  lives,
  builtinLiveGroups = [],
  parses,
  spiders,
  warnings,
  onImport,
  importing = false,
  rawText = null,
}: {
  sites: PreviewEntry[];
  lives: PreviewLive[];
  builtinLiveGroups?: PreviewLiveGroup[];
  parses: PreviewParse[];
  spiders: PreviewSpider[];
  warnings: string[];
  onImport: (selection: ParsedSelection) => void | Promise<void>;
  importing?: boolean;
  /** 配置原文：用于按名称查回站点条目的原始 JSON；缺省时弹窗提示原文无对应条目 */
  rawText?: string | null;
}) {
  const [search, setSearch] = useState("");
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [selectedLives, setSelectedLives] = useState<Set<number>>(new Set());
  const [selectedBuiltin, setSelectedBuiltin] = useState<Set<number>>(new Set());
  const [selectedParses, setSelectedParses] = useState<Set<number>>(new Set());
  const [selectedSpiders, setSelectedSpiders] = useState<Set<number>>(new Set());
  const [selectedSiteTypes, setSelectedSiteTypes] = useState<number[]>([]);
  const [selectedSpiderTypes, setSelectedSpiderTypes] = useState<SpiderType[]>([]);
  const [parseTypeFilter, setParseTypeFilter] = useState("all");
  const [openSites, setOpenSites] = useState(true);
  const [openLives, setOpenLives] = useState(true);
  const [openBuiltin, setOpenBuiltin] = useState(true);
  const [openParses, setOpenParses] = useState(true);
  const [openSpiders, setOpenSpiders] = useState(true);
  const [openWarnings, setOpenWarnings] = useState(false);
  const [previewPageSize, setPreviewPageSize] = useState(20);
  const [pageSites, setPageSites] = useState(1);
  const [pageLives, setPageLives] = useState(1);
  const [pageParses, setPageParses] = useState(1);
  const [pageSpiders, setPageSpiders] = useState(1);
  const [checks, setChecks] = useState<Record<number, BatchSiteCheckResultItem>>({});
  const [hostOverrides, setHostOverrides] = useState<Record<number, string>>({});
  const [hostPickerFor, setHostPickerFor] = useState<number | null>(null);
  const [extFor, setExtFor] = useState<number | null>(null);
  const [rawJsonFor, setRawJsonFor] = useState<number | null>(null);
  const [rawLiveFor, setRawLiveFor] = useState<number | null>(null);
  const [rawBuiltinFor, setRawBuiltinFor] = useState<number | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingOne, setCheckingOne] = useState<number | null>(null);

  /**
   * 原文 sites[] 按展示名（解析时的 label = name/key）建索引，供「原始 JSON」操作查回条目。
   * 解析会按 api 去重、补全相对地址，故不能直接用下标对齐；匹配不到时提示原文无对应条目。
   */
  const rawSiteByName = useMemo(() => {
    const map = new Map<string, Record<string, unknown>>();
    if (!rawText) return map;
    try {
      const value = parseLooseJson(rawText) as { sites?: unknown };
      const list = Array.isArray(value?.sites) ? value.sites : [];
      list.forEach((item, i) => {
        if (!item || typeof item !== "object") return;
        const s = item as Record<string, unknown>;
        const label =
          typeof s.name === "string"
            ? s.name
            : typeof s.key === "string"
              ? s.key
              : `第 ${i + 1} 条`;
        if (!map.has(label)) map.set(label, s);
      });
    } catch {
      // 原文解析失败时保持空索引，操作里给出「无对应条目」提示
    }
    return map;
  }, [rawText]);

  /**
   * 原文 lives[] 分别按展示名 / 分组名建索引，供直播与内置分组「原始配置」查回条目。
   * 外部条目：label = name（无 name 时为「直播第 N 条」），与解析一致；
   * 内置条目：按 joinGroupName(name, password) 对齐原文 group 字段（含 `_密码`）。
   * 匹配不到时提示原文无对应条目。
   */
  const rawLiveIndexes = useMemo(() => {
    const byName = new Map<string, Record<string, unknown>>();
    const byGroup = new Map<string, Record<string, unknown>>();
    if (!rawText) return { byName, byGroup };
    try {
      const value = parseLooseJson(rawText) as { lives?: unknown };
      const list = Array.isArray(value?.lives) ? value.lives : [];
      list.forEach((item, i) => {
        if (!item || typeof item !== "object") return;
        const l = item as Record<string, unknown>;
        if (Array.isArray(l.channels)) {
          if (typeof l.group === "string" && l.group.trim() && !byGroup.has(l.group.trim())) {
            byGroup.set(l.group.trim(), l);
          }
          return;
        }
        const label =
          typeof l.name === "string" && l.name.trim() ? l.name.trim() : `直播第 ${i + 1} 条`;
        if (!byName.has(label)) byName.set(label, l);
      });
    } catch {
      // 原文解析失败时保持空索引，操作里给出「无对应条目」提示
    }
    return { byName, byGroup };
  }, [rawText]);

  /** 区块内的全选/反选按钮：只作用于本区块的可见条目 */
  function sectionSelectOps(
    visible: number[],
    setter: React.Dispatch<React.SetStateAction<Set<number>>>,
    onSelectAll?: (visible: number[]) => void,
  ) {
    if (!selectMode) return null;
    const invert = (prev: Set<number>) => {
      const next = new Set<number>();
      for (const i of visible) if (!prev.has(i)) next.add(i);
      return next;
    };
    return (
      <>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setter(new Set(visible));
            onSelectAll?.(visible);
          }}
        >
          全选
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setter(invert)}>
          反选
        </Button>
      </>
    );
  }

  /** Java 接口绑定的 Jar 在 spider 区块里对应的条目下标（按干净 url 匹配） */
  function jarSpiderIndex(binding: PreviewEntry["jarBinding"]): number | null {
    if (!binding) return null;
    const idx = spiders.findIndex((s) => s.url === binding.url);
    return idx >= 0 ? idx : null;
  }

  /** 勾选站点时连带勾选其绑定 Jar；只做正向联动，取消勾选不反选（其它接口可能共用该 Jar） */
  function toggleSiteWithJar(index: number, checked: boolean) {
    toggleIn(setSelected, index, checked);
    if (!checked) return;
    const spiderIdx = jarSpiderIndex(sites[index]?.jarBinding);
    if (spiderIdx !== null) toggleIn(setSelectedSpiders, spiderIdx, true);
  }

  /** 站点区块「全选」时，把被选中的 Java 接口绑定的 Jar 也一并勾上 */
  function selectAllSitesWithJars(visible: number[]) {
    setSelectedSpiders((prev) => {
      const next = new Set(prev);
      for (const i of visible) {
        const spiderIdx = jarSpiderIndex(sites[i]?.jarBinding);
        if (spiderIdx !== null) next.add(spiderIdx);
      }
      return next;
    });
  }

  const visibleIndexes = sites.map((_, i) => i).filter((i) => {
    const entry = sites[i]!;
    if (selectedSiteTypes.length && !selectedSiteTypes.includes(entry.type)) return false;
    if (
      entry.type === 3 &&
      selectedSpiderTypes.length &&
      (!entry.spiderType || !selectedSpiderTypes.includes(entry.spiderType))
    )
      return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return entry.name.toLowerCase().includes(q) || entry.api.toLowerCase().includes(q);
  });

  const visibleLiveIndexes = lives.map((_, i) => i).filter((i) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const entry = lives[i]!;
    return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
  });

  const visibleParseIndexes = parses.map((_, i) => i).filter((i) => {
    const entry = parses[i]!;
    if (parseTypeFilter !== "all" && String(entry.type) !== parseTypeFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
  });

  const visibleSpiderIndexes = spiders.map((_, i) => i).filter((i) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const entry = spiders[i]!;
    return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
  });

  // 筛选条件变化时回到第一页（各区块独立分页）
  useEffect(() => {
    setPageSites(1);
    setPageLives(1);
    setPageParses(1);
    setPageSpiders(1);
  }, [search, selectedSiteTypes, selectedSpiderTypes, parseTypeFilter]);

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
    selected.size + selectedLives.size + selectedBuiltin.size + selectedParses.size + selectedSpiders.size;
  const totalEntries =
    sites.length + lives.length + builtinLiveGroups.length + parses.length + spiders.length;

  /** 站点级批量检测：给定的预览下标集合（不落库，仅展示） */
  async function runChecks(indexes: number[], single?: number) {
    if (indexes.length === 0) return;
    if (single !== undefined) setCheckingOne(single);
    else setCheckingAll(true);
    try {
      const res = await fetch("/api/site-checks/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checks: indexes.map((i) => ({
            type: sites[i]!.type,
            api: sites[i]!.api,
            spiderType: sites[i]!.spiderType ?? null,
            host: hostOverrides[i] ?? sites[i]!.host ?? null,
          })),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        results?: BatchSiteCheckResultItem[];
        error?: string;
      };
      if (!res.ok) {
        notify.error(body.error ?? "检测失败");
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
        notify.success(`检测完成：${okCount}/${body.results?.length ?? 0} 可用`);
      }
    } finally {
      if (single !== undefined) setCheckingOne(null);
      else setCheckingAll(false);
    }
  }

  async function handleImport() {
    const selection: ParsedSelection = {
      sites: [...selected],
      lives: [...selectedLives],
      builtinLiveGroups: [...selectedBuiltin],
      parses: [...selectedParses],
      spiders: [...selectedSpiders],
      hostOverrides,
    };
    if (totalSelected === 0) {
      notify.warning("请至少选择一个要导入的条目");
      return;
    }
    await onImport(selection);
  }

  return (
    <>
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
      {totalEntries === 0 && (
        <Alert variant="info">
          <Info />
          <AlertDescription>配置中没有可导入的条目</AlertDescription>
        </Alert>
      )}
      {totalEntries > 0 && (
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
            {sites.length > 0 && (
              <section className="rounded-base border border-border">
                <SectionHeader
                  label="站点"
                  count={sites.length}
                  selectedCount={selected.size}
                  open={openSites}
                  onToggle={() => setOpenSites((o) => !o)}
                />
                {openSites && (
                  <div className="border-t border-border">
                    <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                      <TypeTreeFilter
                        selectedTypes={selectedSiteTypes}
                        selectedSpiderTypes={selectedSpiderTypes}
                        onChange={(types, spiderTypes) => {
                          setSelectedSiteTypes(types);
                          setSelectedSpiderTypes(spiderTypes);
                        }}
                      />
                      {sectionSelectOps(visibleIndexes, setSelected, selectAllSitesWithJars)}
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={checkingAll || visibleIndexes.length === 0}
                        onClick={() => void runChecks(visibleIndexes)}
                      >
                        <Zap />
                        站点检测
                      </Button>
                    </div>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {selectMode && <TableHead className="w-10">选择</TableHead>}
                          <TableHead>名称</TableHead>
                          <TableHead>类型</TableHead>
                          <TableHead>接口地址</TableHead>
                          <TableHead className="w-20">扩展参数</TableHead>
                          <TableHead>资源站 Host</TableHead>
                          <TableHead>标记</TableHead>
                          <TableHead className="w-24">操作</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedSites.items.map((index) => {
                          const entry = sites[index]!;
                          const check = checks[index];
                          return (
                            <TableRow key={index}>
                              {selectMode && (
                                <TableCell>
                                  <Checkbox
                                    checked={selected.has(index)}
                                    disabled={entry.spiderType === "java" && !entry.jarBinding}
                                    onCheckedChange={(checked) =>
                                      toggleSiteWithJar(index, checked === true)
                                    }
                                    aria-label={`选择 ${entry.name}${
                                      entry.spiderType === "java" && !entry.jarBinding
                                        ? "（无效：缺少 Jar 包）"
                                        : ""
                                    }`}
                                  />
                                </TableCell>
                              )}
                              <TableCell className="max-w-44 truncate font-medium">{entry.name}</TableCell>
                              <TableCell>
                                <Badge variant="outline">
                                  {entry.type} · {SITE_TYPE_LABELS[entry.type]}
                                  {entry.type === 3 &&
                                    ` / ${entry.spiderType ? SPIDER_TYPE_SHORT_LABELS[entry.spiderType] : "未分类"}`}
                                </Badge>
                              </TableCell>
                              <TableCell className="max-w-80 font-mono text-xs text-muted-foreground">
                                <div className="flex items-center gap-2 truncate">
                                  <span className="truncate">
                                    {/^https?:\/\//i.test(entry.api) ? (
                                      <ExternalLink href={entry.api} className="text-muted-foreground" />
                                    ) : (
                                      entry.api
                                    )}
                                  </span>
                                  {entry.spiderType === "java" && (
                                    <span className="flex shrink-0 items-center gap-1 text-subtle">
                                      <span aria-hidden>{JAR_LINK_SYMBOL}</span>
                                      {entry.jarBinding ? (
                                        <span title={entry.jarBinding.url}>
                                          JAR: {jarNameFromUrl(entry.jarBinding.url)}
                                        </span>
                                      ) : (
                                        "JAR: 未绑定（无效接口）"
                                      )}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="max-w-52">
                                {entry.ext ? (
                                  <button
                                    type="button"
                                    className="block w-full truncate text-left font-mono text-xs hover:underline"
                                    title={entry.ext}
                                    aria-label={`查看 ${entry.name} 的扩展参数`}
                                    onClick={() => setExtFor(index)}
                                  >
                                    {entry.ext}
                                  </button>
                                ) : (
                                  <span className="text-xs text-subtle">-</span>
                                )}
                              </TableCell>
                              <TableCell className="max-w-40 font-mono text-xs text-muted-foreground">
                                {(() => {
                                  const targets = check?.targetHosts ?? [];
                                  const current = hostOverrides[index] ?? entry.host ?? null;
                                  const options = targets.map((t) => t.host);
                                  const display =
                                    current && options.includes(current)
                                      ? current
                                      : (targets.find((t) => t.ok)?.host ?? options[0] ?? current);
                                  return (
                                    <div className="flex items-center gap-1">
                                      {display ? (
                                        <ExternalLink href={`https://${display}`} className="truncate text-muted-foreground">
                                          {display}
                                        </ExternalLink>
                                      ) : (
                                        <span className="text-subtle">-</span>
                                      )}
                                      {targets.length > 1 && (
                                        <Dialog
                                          open={hostPickerFor === index}
                                          onOpenChange={(open) => setHostPickerFor(open ? index : null)}
                                        >
                                          <DialogTrigger asChild>
                                            <Button
                                              variant="ghost"
                                              size="icon"
                                              className="size-6 shrink-0"
                                              aria-label={`查看 ${entry.name} 的全部目标资源站（${targets.length} 个）`}
                                              title={`查看全部 ${targets.length} 个目标资源站`}
                                            >
                                              <ChevronDown />
                                            </Button>
                                          </DialogTrigger>
                                          <DialogContent>
                                            <DialogHeader>
                                              <DialogTitle>目标资源站 · {entry.name}</DialogTitle>
                                            </DialogHeader>
                                            <div className="flex max-h-96 flex-col gap-1 overflow-y-auto">
                                              {targets.map((t) => (
                                                <button
                                                  key={t.host}
                                                  type="button"
                                                  onClick={() => {
                                                    setHostOverrides((prev) => ({ ...prev, [index]: t.host }));
                                                    setHostPickerFor(null);
                                                  }}
                                                  className={cn(
                                                    "flex w-full items-center justify-between gap-2 rounded-base px-3 py-2 text-left text-sm hover:bg-muted",
                                                    display === t.host && "bg-muted font-medium",
                                                  )}
                                                >
                                                  <span className="truncate font-mono">{t.host}</span>
                                                  <span className="shrink-0 text-xs text-muted-foreground">
                                                    {t.ok ? `可用 ${t.latencyMs}ms` : "失效"}
                                                  </span>
                                                </button>
                                              ))}
                                            </div>
                                          </DialogContent>
                                        </Dialog>
                                      )}
                                    </div>
                                  );
                                })()}
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {entry.existing && (
                                    <Badge variant="warning">已存在 · 将跳过</Badge>
                                  )}
                                  {entry.spiderType === "java" && !entry.jarBinding && (
                                    <Badge variant="danger">无效：缺少 Jar 包</Badge>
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
                                <div className="flex gap-0.5">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    title="检测"
                                    aria-label={`检测 ${entry.name}`}
                                    disabled={checkingOne === index}
                                    onClick={() => void runChecks([index], index)}
                                  >
                                    <Activity />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    title="原始 JSON"
                                    aria-label={`查看 ${entry.name} 的原始 JSON`}
                                    onClick={() => setRawJsonFor(index)}
                                  >
                                    <FileJson />
                                  </Button>
                                </div>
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
                    <Dialog
                      open={extFor !== null}
                      onOpenChange={(open) => {
                        if (!open) setExtFor(null);
                      }}
                    >
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>扩展参数 · {extFor !== null ? sites[extFor]?.name : ""}</DialogTitle>
                        </DialogHeader>
                        <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-base bg-muted p-4 font-mono text-xs leading-relaxed">
                          {extFor !== null ? (sites[extFor]?.ext ?? "") : ""}
                        </pre>
                      </DialogContent>
                    </Dialog>
                    <Dialog
                      open={rawJsonFor !== null}
                      onOpenChange={(open) => {
                        if (!open) setRawJsonFor(null);
                      }}
                    >
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>
                            原始 JSON · {rawJsonFor !== null ? sites[rawJsonFor]?.name : ""}
                          </DialogTitle>
                        </DialogHeader>
                        {(() => {
                          const raw =
                            rawJsonFor !== null
                              ? rawSiteByName.get(sites[rawJsonFor]?.name ?? "")
                              : undefined;
                          return raw ? (
                            <div className="max-h-[32rem] overflow-auto rounded-base bg-muted p-4 text-xs">
                              <JSONView
                                value={raw}
                                displayDataTypes={false}
                                shortenTextAfterLength={80}
                                style={{ ...lightTheme, backgroundColor: "transparent", fontSize: 12 }}
                              />
                            </div>
                          ) : (
                            <p className="py-6 text-center text-sm text-subtle">原文中无对应条目</p>
                          );
                        })()}
                      </DialogContent>
                    </Dialog>
                  </div>
                )}
              </section>
            )}
            {/* 直播区块（只读 + 可折叠）：一条 = 一个分组 + 一条频道（TXT 源地址） */}
            {lives.length > 0 && (
              <section className="rounded-base border border-border">
                <SectionHeader
                  label="直播"
                  count={lives.length}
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
                      外部订阅条目：每条落为一个外部直播源，可到「外部直播源」页抓取并解析导入频道
                    </p>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {selectMode && <TableHead className="w-10">选择</TableHead>}
                          <TableHead>名称</TableHead>
                          <TableHead>订阅地址</TableHead>
                          <TableHead>标记</TableHead>
                          <TableHead className="w-20">操作</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedLives.items.map((index) => {
                          const entry = lives[index]!;
                          return (
                            <TableRow key={index}>
                              {selectMode && (
                                <TableCell>
                                  <Checkbox
                                    checked={selectedLives.has(index)}
                                    onCheckedChange={(checked) => toggleIn(setSelectedLives, index, checked === true)}
                                    aria-label={`选择直播 ${entry.name}`}
                                  />
                                </TableCell>
                              )}
                              <TableCell className="max-w-44 truncate font-medium">{entry.name}</TableCell>
                              <TableCell className="max-w-80 truncate font-mono text-xs text-muted-foreground">
                                <ExternalLink href={entry.url} className="text-muted-foreground" />
                              </TableCell>
                              <TableCell>
                                {entry.sourceExists && (
                                  <Badge variant="warning">外部直播源已存在 · 导入将更新</Badge>
                                )}
                              </TableCell>
                              <TableCell>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  title="原始配置"
                                  aria-label={`查看 ${entry.name} 的原始配置`}
                                  onClick={() => setRawLiveFor(index)}
                                >
                                  <FileJson />
                                </Button>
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
                    <Dialog
                      open={rawLiveFor !== null}
                      onOpenChange={(open) => {
                        if (!open) setRawLiveFor(null);
                      }}
                    >
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>
                            原始配置 · {rawLiveFor !== null ? lives[rawLiveFor]?.name : ""}
                          </DialogTitle>
                        </DialogHeader>
                        {(() => {
                          const raw =
                            rawLiveFor !== null
                              ? rawLiveIndexes.byName.get(lives[rawLiveFor]?.name ?? "")
                              : undefined;
                          return raw ? (
                            <div className="max-h-[32rem] overflow-auto rounded-base bg-muted p-4 text-xs">
                              <JSONView
                                value={raw}
                                displayDataTypes={false}
                                shortenTextAfterLength={80}
                                style={{ ...lightTheme, backgroundColor: "transparent", fontSize: 12 }}
                              />
                            </div>
                          ) : (
                            <p className="py-6 text-center text-sm text-subtle">原文中无对应条目</p>
                          );
                        })()}
                      </DialogContent>
                    </Dialog>
                  </div>
                )}
              </section>
            )}
            {/* 内置 JSON 直播区块：直接导入为频道组与频道 */}
            {builtinLiveGroups.length > 0 && (
              <section className="rounded-base border border-border">
                <SectionHeader
                  label="内置直播分组"
                  count={builtinLiveGroups.length}
                  selectedCount={selectedBuiltin.size}
                  open={openBuiltin}
                  onToggle={() => setOpenBuiltin((o) => !o)}
                />
                {openBuiltin && (
                  <div className="border-t border-border">
                    {selectMode && (
                      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                        {sectionSelectOps(
                          builtinLiveGroups.map((_, i) => i),
                          setSelectedBuiltin,
                        )}
                      </div>
                    )}
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {selectMode && <TableHead className="w-10">选择</TableHead>}
                          <TableHead>分组名</TableHead>
                          <TableHead>频道</TableHead>
                          <TableHead>标记</TableHead>
                          <TableHead className="w-20">操作</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {builtinLiveGroups.map((g, index) => (
                          <TableRow key={index}>
                            {selectMode && (
                              <TableCell>
                                <Checkbox
                                  checked={selectedBuiltin.has(index)}
                                  onCheckedChange={(checked) =>
                                    toggleIn(setSelectedBuiltin, index, checked === true)
                                  }
                                  aria-label={`选择内置分组 ${g.name}`}
                                />
                              </TableCell>
                            )}
                            <TableCell className="font-medium">
                              {g.name}
                              {g.password && (
                                <span className="ml-2 text-xs text-muted-foreground">
                                  密码：{g.password}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {g.channels.length} 个频道
                            </TableCell>
                            <TableCell>
                              {g.groupExists && <Badge variant="warning">同名分组已存在 · 将归并</Badge>}
                            </TableCell>
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="icon"
                                title="原始配置"
                                aria-label={`查看内置分组 ${g.name} 的原始配置`}
                                onClick={() => setRawBuiltinFor(index)}
                              >
                                <FileJson />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <Dialog
                      open={rawBuiltinFor !== null}
                      onOpenChange={(open) => {
                        if (!open) setRawBuiltinFor(null);
                      }}
                    >
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>
                            原始配置 · 内置分组{" "}
                            {rawBuiltinFor !== null ? builtinLiveGroups?.[rawBuiltinFor]?.name : ""}
                          </DialogTitle>
                        </DialogHeader>
                        {(() => {
                          const g =
                            rawBuiltinFor !== null ? builtinLiveGroups?.[rawBuiltinFor] : undefined;
                          const raw = g
                            ? rawLiveIndexes.byGroup.get(joinGroupName(g.name, g.password))
                            : undefined;
                          return raw ? (
                            <div className="max-h-[32rem] overflow-auto rounded-base bg-muted p-4 text-xs">
                              <JSONView
                                value={raw}
                                displayDataTypes={false}
                                shortenTextAfterLength={80}
                                style={{ ...lightTheme, backgroundColor: "transparent", fontSize: 12 }}
                              />
                            </div>
                          ) : (
                            <p className="py-6 text-center text-sm text-subtle">原文中无对应条目</p>
                          );
                        })()}
                      </DialogContent>
                    </Dialog>
                  </div>
                )}
              </section>
            )}
            {/* 解析器区块（只读 + 可折叠） */}
            {parses.length > 0 && (
              <section className="rounded-base border border-border">
                <SectionHeader
                  label="解析器"
                  count={parses.length}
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
                          const entry = parses[index]!;
                          return (
                            <TableRow key={index}>
                              {selectMode && (
                                <TableCell>
                                  <Checkbox
                                    checked={selectedParses.has(index)}
                                    onCheckedChange={(checked) => toggleIn(setSelectedParses, index, checked === true)}
                                    aria-label={`选择解析器 ${entry.name}`}
                                  />
                                </TableCell>
                              )}
                              <TableCell className="max-w-44 truncate font-medium">{entry.name}</TableCell>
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
            {/* spider jar 区块（只读 + 可折叠） */}
            {spiders.length > 0 && (
              <section className="rounded-base border border-border">
                <SectionHeader
                  label="Spider jar"
                  count={spiders.length}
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
                          const entry = spiders[index]!;
                          return (
                            <TableRow key={index}>
                              {selectMode && (
                                <TableCell>
                                  <Checkbox
                                    checked={selectedSpiders.has(index)}
                                    onCheckedChange={(checked) => toggleIn(setSelectedSpiders, index, checked === true)}
                                    aria-label={`选择 spider ${entry.name}`}
                                  />
                                </TableCell>
                              )}
                              <TableCell className="max-w-44 truncate font-medium">{entry.name}</TableCell>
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
    </>
  );
}
