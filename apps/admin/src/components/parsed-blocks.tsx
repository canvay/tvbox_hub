import { useMemo, useState, type ReactNode } from "react";
import {
  CollapsibleSection,
  JsonViewThemed,
  notify,
  SiteCheckBadge,
  StateEmpty,
  StatusBadge,
} from "@/components/common";
import {
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
  columnWidth,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Activity, ChevronDown, FileJson, Info, TriangleAlert, Zap } from "lucide-react";
import type {
  BatchSiteCheckResultItem,
  ImportSkippedDuplicate,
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ExternalLink } from "@/components/external-link";
import { siteTypeFacetConfig } from "@/components/type-tree-filter";
import { cn } from "@/lib/utils";

/** 预览表格沿用的轻量列描述；统一转换为 TanStack ColumnDef 后交给新表格渲染 */
type PreviewColumn<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** 列宽类名（见 column-width.ts） */
  className?: string;
  cellClassName?: string;
};

function toColumnDefs<T>(columns: PreviewColumn<T>[]): ColumnDef<T>[] {
  return columns.map((column) => ({
    id: column.key,
    header: typeof column.header === "string" ? column.header : () => column.header,
    cell: ({ row }) => column.cell(row.original),
    meta: { className: column.className, tdClassName: column.cellClassName },
    enableSorting: false,
  }));
}

/** 解析条目上的库内状态标记：解析页由 preview 端点带出；详情快照解析时缺省 */
export type PreviewEntry = ParsedSiteEntry & {
  existing?: boolean;
  siteId?: number | null;
  siteName?: string | null;
};
export type PreviewLive = ParsedLiveEntry & { sourceExists?: boolean };
export type PreviewLiveGroup = ParsedLiveGroup & {
  groupExists?: boolean;
  duplicateLineCount?: number;
  duplicateLines?: string[];
};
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

/** 全量配置导入结果：含各类新增/覆盖统计与按身份跳过的明细 */
export interface ParsedImportResult {
  imported: number;
  updated: number;
  livesImported: number;
  groupsCreated?: number;
  channelsCreated?: number;
  urlsMerged?: number;
  parsesImported: number;
  parsesUpdated: number;
  spidersImported: number;
  spidersUpdated: number;
  skipped: string[];
  duplicateSkipped: ImportSkippedDuplicate[];
  checkResults: Array<{ name: string; ok: boolean | null; reason?: string }>;
}

/**
 * 把勾选项提交到导入端点；解析页与详情页共用，错误以异常抛出由调用方提示。
 * source 是来源外部数据源：导入新建的条目都把来源记为它。
 */
export async function submitParsedImport(
  selection: ParsedSelection,
  sets: ParsedSets,
  source: { type: "external-config"; id: number },
): Promise<ParsedImportResult> {
  const res = await fetch("/api/sites/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      source,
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
  const body = (await res.json().catch(() => ({}))) as ParsedImportResult & { error?: string };
  if (!res.ok) throw new Error(body.error ?? "导入失败");
  return body;
}

const PARSE_TYPE_OPTIONS = PARSE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${PARSE_TYPE_LABELS[t]}`,
}));

function toggleIn(
  setter: React.Dispatch<React.SetStateAction<Set<number>>>,
  index: number,
  checked: boolean,
) {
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
  variant = "default",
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
  /** detail 模式：勾选框常驻、批量操作用悬浮条，与「外部直播源」详情一致 */
  variant?: "default" | "detail";
}) {
  const isDetail = variant === "detail";
  const [search, setSearch] = useState("");
  const [selectMode, setSelectMode] = useState(false);
  /** detail 模式恒为勾选态，其他模式沿用「批量导入」开关 */
  const effectiveSelectMode = isDetail || selectMode;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [selectedLives, setSelectedLives] = useState<Set<number>>(new Set());
  const [selectedBuiltin, setSelectedBuiltin] = useState<Set<number>>(new Set());
  const [selectedParses, setSelectedParses] = useState<Set<number>>(new Set());
  const [selectedSpiders, setSelectedSpiders] = useState<Set<number>>(new Set());
  const [selectedSiteTypes, setSelectedSiteTypes] = useState<number[]>([]);
  const [selectedSpiderTypes, setSelectedSpiderTypes] = useState<SpiderType[]>([]);
  const [parseTypeFilter, setParseTypeFilter] = useState("all");
  const [openSites, setOpenSites] = useState(false);
  const [openLives, setOpenLives] = useState(false);
  const [openBuiltin, setOpenBuiltin] = useState(false);
  const [openParses, setOpenParses] = useState(false);
  const [openSpiders, setOpenSpiders] = useState(false);
  const [openWarnings, setOpenWarnings] = useState(false);
  const [checks, setChecks] = useState<Record<number, BatchSiteCheckResultItem>>({});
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

  /** 区块表头的全选勾选框：与其他页面表格一致，作用于本区块可见条目 */
  function sectionSelectHeader(
    visible: number[],
    selectedSet: Set<number>,
    setter: React.Dispatch<React.SetStateAction<Set<number>>>,
    onSelectAll?: (visible: number[]) => void,
  ): ReactNode {
    if (!effectiveSelectMode) return "选择";
    const count = visible.filter((i) => selectedSet.has(i)).length;
    const checked =
      visible.length > 0 && count === visible.length ? true : count > 0 ? "indeterminate" : false;
    return (
      <Checkbox
        checked={checked}
        onCheckedChange={(value) => {
          if (value === true) {
            setter(new Set(visible));
            onSelectAll?.(visible);
          } else {
            setter(new Set());
          }
        }}
        aria-label="全选本页"
        className="translate-y-0.5"
      />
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

  const visibleIndexes = sites
    .map((_, i) => i)
    .filter((i) => {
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

  const visibleLiveIndexes = lives
    .map((_, i) => i)
    .filter((i) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      const entry = lives[i]!;
      return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
    });

  const visibleParseIndexes = parses
    .map((_, i) => i)
    .filter((i) => {
      const entry = parses[i]!;
      if (parseTypeFilter !== "all" && String(entry.type) !== parseTypeFilter) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
    });

  const visibleSpiderIndexes = spiders
    .map((_, i) => i)
    .filter((i) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      const entry = spiders[i]!;
      return entry.name.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q);
    });

  type IndexedRow<T> = { index: number; entry: T };

  const siteColumns: PreviewColumn<IndexedRow<PreviewEntry>>[] = [
    ...(effectiveSelectMode
      ? [
          {
            key: "select",
            header: sectionSelectHeader(
              visibleIndexes,
              selected,
              setSelected,
              selectAllSitesWithJars,
            ),
            className: columnWidth.select,
            cell: (row: IndexedRow<PreviewEntry>) => {
              const entry = row.entry;
              return (
                <Checkbox
                  checked={selected.has(row.index)}
                  disabled={entry.spiderType === "java" && !entry.jarBinding}
                  onCheckedChange={(checked) => toggleSiteWithJar(row.index, checked === true)}
                  aria-label={`选择 ${entry.name}${
                    entry.spiderType === "java" && !entry.jarBinding ? "（无效：缺少爬虫包）" : ""
                  }`}
                />
              );
            },
          },
        ]
      : []),
    {
      key: "name",
      header: "名称",
      cell: (row) => row.entry.name,
      className: columnWidth.name,
      cellClassName: "truncate font-medium",
    },
    {
      key: "type",
      header: "类型",
      className: columnWidth.compact,
      cell: (row) => (
        <Badge variant="outline">
          {row.entry.type} · {SITE_TYPE_LABELS[row.entry.type]}
          {row.entry.type === 3 &&
            ` / ${row.entry.spiderType ? SPIDER_TYPE_SHORT_LABELS[row.entry.spiderType] : "未分类"}`}
        </Badge>
      ),
    },
    {
      key: "api",
      header: "接口地址",
      className: columnWidth.address,
      cell: (row) => {
        const entry = row.entry;
        return (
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
                    爬虫包: {jarNameFromUrl(entry.jarBinding.url)}
                  </span>
                ) : (
                  "爬虫包: 未绑定（无效接口）"
                )}
              </span>
            )}
          </div>
        );
      },
      cellClassName: "truncate font-mono text-xs text-muted-foreground",
    },
    {
      key: "flags",
      header: "标记",
      className: columnWidth.medium,
      cell: (row) => {
        const entry = row.entry;
        const check = checks[row.index];
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {entry.existing && (
              <StatusBadge tone="warning" title={`接口地址：${entry.api}`}>
                已存在 · 将跳过
              </StatusBadge>
            )}
            {entry.spiderType === "java" && !entry.jarBinding && (
              <StatusBadge tone="danger">无效：缺少爬虫包</StatusBadge>
            )}
            {check && (
              <SiteCheckBadge ok={check.ok} latencyMs={check.latencyMs} reason={check.reason} />
            )}
          </div>
        );
      },
    },
    {
      key: "actions",
      header: null,
      className: columnWidth.actions,
      cell: (row) => (
        <DataTableRowActions
          label={`操作 ${row.entry.name}`}
          actions={[
            {
              label: "检测",
              icon: Activity,
              disabled: checkingOne === row.index,
              onSelect: () => void runChecks([row.index], row.index),
            },
            {
              label: "原始 JSON",
              icon: FileJson,
              onSelect: () => setRawJsonFor(row.index),
            },
          ]}
        />
      ),
    },
  ];

  const liveColumns: PreviewColumn<IndexedRow<PreviewLive>>[] = [
    ...(effectiveSelectMode
      ? [
          {
            key: "select",
            header: sectionSelectHeader(visibleLiveIndexes, selectedLives, setSelectedLives),
            className: columnWidth.select,
            cell: (row: IndexedRow<PreviewLive>) => (
              <Checkbox
                checked={selectedLives.has(row.index)}
                onCheckedChange={(checked) =>
                  toggleIn(setSelectedLives, row.index, checked === true)
                }
                aria-label={`选择直播 ${row.entry.name}`}
              />
            ),
          },
        ]
      : []),
    {
      key: "name",
      header: "名称",
      cell: (row) => row.entry.name,
      className: columnWidth.name,
      cellClassName: "truncate font-medium",
    },
    {
      key: "url",
      header: "订阅地址",
      className: columnWidth.address,
      cell: (row) => <ExternalLink href={row.entry.url} className="text-muted-foreground" />,
      cellClassName: "truncate font-mono text-xs text-muted-foreground",
    },
    {
      key: "flags",
      header: "标记",
      className: columnWidth.medium,
      cell: (row) =>
        row.entry.sourceExists && (
          <StatusBadge tone="warning" title={`站点地址：${row.entry.url}`}>
            已存在 · 将跳过
          </StatusBadge>
        ),
    },
    {
      key: "actions",
      header: null,
      className: columnWidth.actions,
      cell: (row) => (
        <DataTableRowActions
          label={`操作 ${row.entry.name}`}
          actions={[
            {
              label: "原始配置",
              icon: FileJson,
              onSelect: () => setRawLiveFor(row.index),
            },
          ]}
        />
      ),
    },
  ];

  const builtinColumns: PreviewColumn<IndexedRow<PreviewLiveGroup>>[] = [
    ...(effectiveSelectMode
      ? [
          {
            key: "select",
            header: sectionSelectHeader(
              builtinLiveGroups.map((_, i) => i),
              selectedBuiltin,
              setSelectedBuiltin,
            ),
            className: columnWidth.select,
            cell: (row: IndexedRow<PreviewLiveGroup>) => (
              <Checkbox
                checked={selectedBuiltin.has(row.index)}
                onCheckedChange={(checked) =>
                  toggleIn(setSelectedBuiltin, row.index, checked === true)
                }
                aria-label={`选择内置分组 ${row.entry.name}`}
              />
            ),
          },
        ]
      : []),
    {
      key: "name",
      header: "分组名",
      className: columnWidth.name,
      cell: (row) => (
        <>
          {row.entry.name}
          {row.entry.password && (
            <span className="ml-2 text-xs text-muted-foreground">密码：{row.entry.password}</span>
          )}
        </>
      ),
      cellClassName: "truncate font-medium",
    },
    {
      key: "channels",
      header: "频道",
      className: columnWidth.count,
      cell: (row) => `${row.entry.channels.length} 个频道`,
      cellClassName: "text-xs text-muted-foreground",
    },
    {
      key: "flags",
      header: "标记",
      className: columnWidth.medium,
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {row.entry.groupExists && (
            <StatusBadge tone="warning">同名分组已存在 · 将归并</StatusBadge>
          )}
          {!!row.entry.duplicateLineCount && (
            <StatusBadge tone="warning" title={row.entry.duplicateLines?.join("\n")}>
              已存在 · 将跳过 {row.entry.duplicateLineCount} 条线路
            </StatusBadge>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: null,
      className: columnWidth.actions,
      cell: (row) => (
        <DataTableRowActions
          label={`操作内置分组 ${row.entry.name}`}
          actions={[
            {
              label: "原始配置",
              icon: FileJson,
              onSelect: () => setRawBuiltinFor(row.index),
            },
          ]}
        />
      ),
    },
  ];

  const parseColumns: PreviewColumn<IndexedRow<PreviewParse>>[] = [
    ...(effectiveSelectMode
      ? [
          {
            key: "select",
            header: sectionSelectHeader(visibleParseIndexes, selectedParses, setSelectedParses),
            className: columnWidth.select,
            cell: (row: IndexedRow<PreviewParse>) => (
              <Checkbox
                checked={selectedParses.has(row.index)}
                onCheckedChange={(checked) =>
                  toggleIn(setSelectedParses, row.index, checked === true)
                }
                aria-label={`选择解析器 ${row.entry.name}`}
              />
            ),
          },
        ]
      : []),
    {
      key: "name",
      header: "名称",
      cell: (row) => row.entry.name,
      className: columnWidth.name,
      cellClassName: "truncate font-medium",
    },
    {
      key: "type",
      header: "类型",
      className: columnWidth.compact,
      cell: (row) => (
        <Badge variant="outline">
          {row.entry.type} · {PARSE_TYPE_LABELS[row.entry.type]}
        </Badge>
      ),
    },
    {
      key: "url",
      header: "地址",
      className: columnWidth.address,
      cell: (row) => <ExternalLink href={row.entry.url} className="text-muted-foreground" />,
      cellClassName: "truncate font-mono text-xs text-muted-foreground",
    },
    {
      key: "flags",
      header: "标记",
      className: columnWidth.medium,
      cell: (row) =>
        row.entry.existing && <StatusBadge tone="warning">已存在 · 勾选后覆盖更新</StatusBadge>,
    },
  ];

  const spiderColumns: PreviewColumn<IndexedRow<PreviewSpider>>[] = [
    ...(effectiveSelectMode
      ? [
          {
            key: "select",
            header: sectionSelectHeader(visibleSpiderIndexes, selectedSpiders, setSelectedSpiders),
            className: columnWidth.select,
            cell: (row: IndexedRow<PreviewSpider>) => (
              <Checkbox
                checked={selectedSpiders.has(row.index)}
                onCheckedChange={(checked) =>
                  toggleIn(setSelectedSpiders, row.index, checked === true)
                }
                aria-label={`选择爬虫包 ${row.entry.name}`}
              />
            ),
          },
        ]
      : []),
    {
      key: "name",
      header: "名称",
      cell: (row) => row.entry.name,
      className: columnWidth.name,
      cellClassName: "truncate font-medium",
    },
    {
      key: "source",
      header: "来源",
      className: columnWidth.compact,
      cell: (row) => (
        <Badge variant="outline">
          {row.entry.source === "site"
            ? `站点${row.entry.detail ? ` · ${row.entry.detail}` : ""}`
            : row.entry.source === "live"
              ? `直播${row.entry.detail ? ` · ${row.entry.detail}` : ""}`
              : "顶层爬虫包"}
        </Badge>
      ),
    },
    {
      key: "url",
      header: "地址",
      className: columnWidth.address,
      cell: (row) => <ExternalLink href={row.entry.url} className="text-muted-foreground" />,
      cellClassName: "truncate font-mono text-xs text-muted-foreground",
    },
    {
      key: "flags",
      header: "标记",
      className: columnWidth.medium,
      cell: (row) =>
        row.entry.existing && <StatusBadge tone="warning">已存在 · 勾选后覆盖更新</StatusBadge>,
    },
  ];

  const totalSelected =
    selected.size +
    selectedLives.size +
    selectedBuiltin.size +
    selectedParses.size +
    selectedSpiders.size;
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
            host: sites[i]!.host ?? null,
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
    };
    if (totalSelected === 0) {
      notify.warning("请至少选择一个要导入的条目");
      return;
    }
    await onImport(selection);
  }

  // 各预览块统一走新表格引擎；筛选仍由上方状态驱动，分页/排序/列显隐交给 TanStack
  const siteRows = visibleIndexes.map((index) => ({ index, entry: sites[index]! }));
  const liveRows = visibleLiveIndexes.map((index) => ({ index, entry: lives[index]! }));
  const builtinRows = builtinLiveGroups.map((entry, index) => ({ index, entry }));
  const parseRows = visibleParseIndexes.map((index) => ({ index, entry: parses[index]! }));
  const spiderRows = visibleSpiderIndexes.map((index) => ({ index, entry: spiders[index]! }));

  const { table: siteTable } = useDataTable({
    data: siteRows,
    columns: toColumnDefs(siteColumns),
    getRowId: (row) => String(row.index),
  });
  // 直播/内置分组/解析器/Spider jar 数据量小，单页全量展示；仅站点表保留分页
  const fullPage = { initialPageSize: Number.MAX_SAFE_INTEGER };
  const { table: liveTable } = useDataTable({
    data: liveRows,
    columns: toColumnDefs(liveColumns),
    getRowId: (row) => String(row.index),
    ...fullPage,
  });
  const { table: builtinTable } = useDataTable({
    data: builtinRows,
    columns: toColumnDefs(builtinColumns),
    getRowId: (row) => String(row.index),
    ...fullPage,
  });
  const { table: parseTable } = useDataTable({
    data: parseRows,
    columns: toColumnDefs(parseColumns),
    getRowId: (row) => String(row.index),
    ...fullPage,
  });
  const { table: spiderTable } = useDataTable({
    data: spiderRows,
    columns: toColumnDefs(spiderColumns),
    getRowId: (row) => String(row.index),
    ...fullPage,
  });

  return (
    <>
      {warnings.length > 0 && (
        <Alert variant="warning">
          <TriangleAlert />
          <div className="min-w-0 flex-1">
            <Collapsible
              open={openWarnings}
              onOpenChange={setOpenWarnings}
              className="group/collapsible"
            >
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2 text-left"
                >
                  <span className="font-medium">已跳过 {warnings.length} 条</span>
                  <ChevronDown className="ml-auto size-4 shrink-0 -rotate-90 transition-transform group-data-[state=open]/collapsible:rotate-0" />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="mt-1 max-h-60 list-disc overflow-auto pl-4">
                  {warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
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
          {!isDetail &&
            (selectMode ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => setSelectMode(false)}>
                  取消勾选
                </Button>
                <span className="text-xs tabular-nums text-muted-foreground">
                  已选 {totalSelected}/{totalEntries}
                </span>
                <Button
                  size="sm"
                  disabled={importing || totalSelected === 0}
                  onClick={() => void handleImport()}
                >
                  导入所选（{totalSelected}）
                </Button>
              </div>
            ) : (
              <Button size="sm" onClick={() => setSelectMode(true)}>
                批量导入
              </Button>
            ))}
          <div
            className={cn(
              isDetail
                ? "divide-y divide-border rounded-base border border-border"
                : "flex flex-col gap-3",
            )}
          >
            {/* 站点区块（只读 + 可折叠） */}
            {sites.length > 0 && (
              <CollapsibleSection
                title="站点"
                count={sites.length}
                selectedCount={selected.size}
                open={openSites}
                onOpenChange={setOpenSites}
                bare={isDetail}
                detail={isDetail}
              >
                <div className={cn("border-t border-border", isDetail && "px-2 py-2")}>
                  <div className="border-b border-border px-3 py-2">
                    <DataTableToolbar
                      table={siteTable}
                      searchPlaceholder="按名称或地址搜索"
                      searchValue={search}
                      onSearchChange={setSearch}
                      filters={[
                        siteTypeFacetConfig({
                          selectedTypes: selectedSiteTypes,
                          selectedSpiderTypes: selectedSpiderTypes,
                          onChange: (types, spiderTypes) => {
                            setSelectedSiteTypes(types);
                            setSelectedSpiderTypes(spiderTypes);
                          },
                        }),
                      ]}
                    />
                  </div>
                  {!isDetail && (
                    <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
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
                  )}
                  <DataTableView table={siteTable} bordered={!isDetail} />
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
                          <div className="max-h-(--code-view-max-height-tall) overflow-auto rounded-base bg-muted p-4 text-xs">
                            <JsonViewThemed
                              value={raw}
                              displayDataTypes={false}
                              shortenTextAfterLength={80}
                            />
                          </div>
                        ) : (
                          <StateEmpty compact description="原文中无对应条目" />
                        );
                      })()}
                    </DialogContent>
                  </Dialog>
                </div>
              </CollapsibleSection>
            )}
            {/* 直播区块（只读 + 可折叠）：一条 = 一个分组 + 一条频道（TXT 源地址） */}
            {lives.length > 0 && (
              <CollapsibleSection
                title="直播"
                count={lives.length}
                selectedCount={selectedLives.size}
                open={openLives}
                onOpenChange={setOpenLives}
                bare={isDetail}
                detail={isDetail}
              >
                <div className={cn("border-t border-border", isDetail && "px-2 py-2")}>
                  <DataTableView table={liveTable} bordered={!isDetail} showPagination={false} />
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
                          <div className="max-h-(--code-view-max-height-tall) overflow-auto rounded-base bg-muted p-4 text-xs">
                            <JsonViewThemed
                              value={raw}
                              displayDataTypes={false}
                              shortenTextAfterLength={80}
                            />
                          </div>
                        ) : (
                          <StateEmpty compact description="原文中无对应条目" />
                        );
                      })()}
                    </DialogContent>
                  </Dialog>
                </div>
              </CollapsibleSection>
            )}
            {/* 内置 JSON 直播区块：直接导入为频道组与频道 */}
            {builtinLiveGroups.length > 0 && (
              <CollapsibleSection
                title="内置直播分组"
                count={builtinLiveGroups.length}
                selectedCount={selectedBuiltin.size}
                open={openBuiltin}
                onOpenChange={setOpenBuiltin}
                bare={isDetail}
                detail={isDetail}
              >
                <div className={cn("border-t border-border", isDetail && "px-2 py-2")}>
                  <DataTableView table={builtinTable} bordered={!isDetail} showPagination={false} />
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
                          <div className="max-h-(--code-view-max-height-tall) overflow-auto rounded-base bg-muted p-4 text-xs">
                            <JsonViewThemed
                              value={raw}
                              displayDataTypes={false}
                              shortenTextAfterLength={80}
                            />
                          </div>
                        ) : (
                          <StateEmpty compact description="原文中无对应条目" />
                        );
                      })()}
                    </DialogContent>
                  </Dialog>
                </div>
              </CollapsibleSection>
            )}
            {/* 解析器区块（只读 + 可折叠） */}
            {parses.length > 0 && (
              <CollapsibleSection
                title="解析器"
                count={parses.length}
                selectedCount={selectedParses.size}
                open={openParses}
                onOpenChange={setOpenParses}
                bare={isDetail}
                detail={isDetail}
              >
                <div className={cn("border-t border-border", isDetail && "px-2 py-2")}>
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
                  </div>
                  <DataTableView table={parseTable} bordered={!isDetail} showPagination={false} />
                </div>
              </CollapsibleSection>
            )}
            {/* spider jar 区块（只读 + 可折叠） */}
            {spiders.length > 0 && (
              <CollapsibleSection
                title="爬虫包"
                count={spiders.length}
                selectedCount={selectedSpiders.size}
                open={openSpiders}
                onOpenChange={setOpenSpiders}
                bare={isDetail}
                detail={isDetail}
              >
                <div className={cn("border-t border-border", isDetail && "px-2 py-2")}>
                  <DataTableView table={spiderTable} bordered={!isDetail} showPagination={false} />
                </div>
              </CollapsibleSection>
            )}
          </div>

          {/* detail 模式：勾选后悬浮批量操作，与「外部直播源」详情一致 */}
          {isDetail && totalSelected > 0 && (
            <div className="fixed bottom-6 left-1/2 z-popover flex -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-popover px-4 py-2 shadow-lg">
              <span className="text-sm font-medium tabular-nums">已选 {totalSelected}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelected(new Set());
                  setSelectedLives(new Set());
                  setSelectedBuiltin(new Set());
                  setSelectedParses(new Set());
                  setSelectedSpiders(new Set());
                }}
              >
                清空
              </Button>
              {selected.size > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={checkingAll}
                  onClick={() => void runChecks([...selected])}
                >
                  <Zap />
                  站点检测
                </Button>
              )}
              <Button size="sm" disabled={importing} onClick={() => void handleImport()}>
                导入勾选
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
