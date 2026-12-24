import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CollapsibleSection,
  ConnectivityBadge,
  ConnectivitySummaryBadge,
  notify,
  PageHeader,
  StateEmpty,
} from "@/components/common";
import {
  DataTableRowActions,
  DataTableView,
  useDataTable,
  columnWidth,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Activity, AlertTriangle, ArrowLeft, ChevronDown, Pencil, RefreshCw } from "lucide-react";
import {
  EXTERNAL_LIVE_CATEGORY_LABELS,
  formatImportSkipDetail,
  type ExternalLiveSource,
  type ImportSkippedDuplicate,
  type LiveLine,
  type LiveLineCheckResult,
  type ParsedLiveGroup,
} from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "@/components/ui/code-block";
import { ExternalLink } from "@/components/external-link";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface ParsedResult {
  groups: ParsedLiveGroup[];
  warnings: string[];
  via: string | null;
  fetchedAt: string | null;
}

/** 频道 key 为 gi:ci，线路 key 为 gi:ci:li，两者不会冲突 */
const keyOf = (gi: number, ci: number) => `${gi}:${ci}`;
const lineKeyOf = (gi: number, ci: number, li: number) => `${gi}:${ci}:${li}`;

type LineNode = {
  kind: "line";
  gi: number;
  ci: number;
  li: number;
  line: LiveLine;
};

type ChannelNode = {
  kind: "channel";
  ch: ParsedLiveGroup["channels"][number];
  gi: number;
  ci: number;
  subRows: LineNode[];
};

type ChannelCellRow = ChannelNode | LineNode;

const rowKey = (row: ChannelCellRow) =>
  row.kind === "channel" ? keyOf(row.gi, row.ci) : lineKeyOf(row.gi, row.ci, row.li);

/** 解析结果视为不可变快照，编辑只作用于本地草稿 */
const cloneGroups = (groups: ParsedLiveGroup[]): ParsedLiveGroup[] =>
  groups.map((g) => ({
    name: g.name,
    ...(g.password ? { password: g.password } : {}),
    channels: g.channels.map((ch) => ({
      name: ch.name,
      urls: ch.urls.map((u) => ({ ...u })),
    })),
  }));

/** 名称显示：默认纯文本，悬浮时出现编辑图标，点击后进入输入态 */
function EditableName({
  value,
  onValueChange,
  label,
  className,
  inputClassName,
}: {
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  className?: string;
  inputClassName?: string;
}) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={value}
        aria-label={label}
        onChange={(e) => onValueChange(e.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            setEditing(false);
          }
        }}
        className={inputClassName}
      />
    );
  }

  return (
    <span className={cn("group/edit flex min-w-0 items-center gap-1", className)}>
      <span className="min-w-0 truncate" title={value}>
        {value || "未命名"}
      </span>
      <button
        type="button"
        aria-label={`编辑${label}`}
        onClick={() => setEditing(true)}
        className="flex size-5 shrink-0 items-center justify-center rounded-base text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover/edit:opacity-100"
      >
        <Pencil className="size-3.5" />
      </button>
    </span>
  );
}

/** 频道 → 线路 树形表格：频道行可展开，线路作为子行同表展示 */
function ChannelTable({
  rows,
  columns,
}: {
  rows: ChannelCellRow[];
  columns: ColumnDef<ChannelCellRow>[];
}) {
  const { table } = useDataTable({
    data: rows,
    columns,
    getRowId: rowKey,
    getSubRows: (row) => (row.kind === "channel" ? row.subRows : undefined),
  });
  return <DataTableView table={table} bordered={false} />;
}

/** 外部直播源详情：基础信息 + 解析结果；组名/频道名悬停编辑，频道可展开成线路子行 */
function ExternalLiveSourceDetailPage({
  id,
  onTitleChange,
}: {
  id: string;
  onTitleChange: (title: string | null) => void;
}) {
  const [source, setSource] = useState<ExternalLiveSource | null>(null);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedResult | null>(null);
  const [draft, setDraft] = useState<ParsedLiveGroup[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<number>>(new Set());
  const [checkingKey, setCheckingKey] = useState<string | null>(null);
  const [checkingSelected, setCheckingSelected] = useState(false);
  /** 检测结果以线路 key 为粒度存储，频道行按子线路聚合显示 */
  const [checkResults, setCheckResults] = useState<Record<string, LiveLineCheckResult>>({});
  const [openRaw, setOpenRaw] = useState(false);
  const [openWarnings, setOpenWarnings] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [skipSummary, setSkipSummary] = useState<ImportSkippedDuplicate[]>([]);
  const [skipDetailsOpen, setSkipDetailsOpen] = useState(false);

  /** 每次解析后重置草稿、勾选、展开与检测结果 */
  const applyParsed = useCallback((body: ParsedResult) => {
    setParsed(body);
    setDraft(cloneGroups(body.groups));
    setSelected(new Set());
    setExpandedGroups(new Set());
    setCheckResults({});
    setCheckingKey(null);
    setOpenWarnings(false);
  }, []);

  const load = useCallback(async () => {
    try {
      const [sourceRes, rawRes, parsedRes] = await Promise.all([
        fetch("/api/external-live-sources"),
        fetch(`/api/external-live-sources/${id}/raw`),
        fetch(`/api/external-live-sources/${id}/parsed`),
      ]);
      if (!sourceRes.ok) throw new Error("外部直播源不存在");
      const list = ((await sourceRes.json()) as { items: ExternalLiveSource[] }).items;
      const found = list.find((s) => String(s.id) === id) ?? null;
      setSource(found);
      onTitleChange(found?.name ?? null);
      if (rawRes.ok) setSnapshot(((await rawRes.json()) as { text: string | null }).text);
      if (parsedRes.ok) applyParsed((await parsedRes.json()) as ParsedResult);
      else setParsed(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载失败");
    }
  }, [id, onTitleChange, applyParsed]);

  useEffect(() => {
    void load();
  }, [load]);

  const doRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await fetch(`/api/external-live-sources/${id}/raw`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok) return notify.error(body.error ?? "抓取失败");
      notify.success("快照已更新，已自动解析");
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  /** 检测若干线路；keys 与 urls 一一对应，结果按线路 key 存储 */
  const doCheckLines = async (keys: string[], urls: LiveLine[], busyKey: string) => {
    setCheckingKey(busyKey);
    try {
      const res = await fetch("/api/lives/check-lines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        results?: LiveLineCheckResult[];
        error?: string;
      };
      if (!res.ok) return notify.error(body.error ?? "线路检测失败");
      const results = body.results ?? [];
      setCheckResults((prev) => {
        const next = { ...prev };
        results.forEach((r, i) => {
          if (keys[i]) next[keys[i]] = r;
        });
        return next;
      });
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "线路检测失败");
    } finally {
      setCheckingKey(null);
    }
  };

  const viewGroups = draft ?? [];

  /** 勾选的频道检测其全部线路，勾选的单条线路单独检测；结果均按线路 key 写回 */
  const doCheckSelected = async () => {
    if (checkingSelected) return;
    const entries: { keys: string[]; urls: LiveLine[] }[] = [];
    viewGroups.forEach((g, gi) => {
      g.channels.forEach((ch, ci) => {
        const cKey = keyOf(gi, ci);
        if (selected.has(cKey)) {
          entries.push({
            keys: ch.urls.map((_, li) => lineKeyOf(gi, ci, li)),
            urls: ch.urls,
          });
          return;
        }
        ch.urls.forEach((u, li) => {
          const lKey = lineKeyOf(gi, ci, li);
          if (selected.has(lKey)) entries.push({ keys: [lKey], urls: [u] });
        });
      });
    });
    if (entries.length === 0 || entries.every((e) => e.urls.length === 0)) return;
    setCheckingSelected(true);
    try {
      const res = await fetch("/api/lives/check-lines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls: entries.flatMap((e) => e.urls) }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        results?: LiveLineCheckResult[];
        error?: string;
      };
      if (!res.ok) return notify.error(body.error ?? "线路检测失败");
      const results = body.results ?? [];
      setCheckResults((prev) => {
        const next = { ...prev };
        let offset = 0;
        for (const e of entries) {
          results.slice(offset, offset + e.urls.length).forEach((r, i) => {
            next[e.keys[i]] = r;
          });
          offset += e.urls.length;
        }
        return next;
      });
      notify.success(`已检测 ${entries.reduce((n, e) => n + e.urls.length, 0)} 条线路`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "线路检测失败");
    } finally {
      setCheckingSelected(false);
    }
  };

  /** 频道勾选态由其子线路决定：全部勾选为 true，部分为 indeterminate，全不勾选为 false */
  const channelCheckState = (gi: number, ci: number): boolean | "indeterminate" => {
    const urls = viewGroups[gi]?.channels[ci]?.urls ?? [];
    if (urls.length === 0) return selected.has(keyOf(gi, ci));
    const count = urls.filter((_, li) => selected.has(lineKeyOf(gi, ci, li))).length;
    if (count === 0) return false;
    return count === urls.length ? true : "indeterminate";
  };

  /** 勾选频道连带其全部线路；取消频道则全部取消 */
  const toggleChannel = (gi: number, ci: number, checked: boolean) => {
    const ch = viewGroups[gi]?.channels[ci];
    if (!ch) return;
    setSelected((prev) => {
      const next = new Set(prev);
      const cKey = keyOf(gi, ci);
      if (checked) {
        next.add(cKey);
        ch.urls.forEach((_, li) => next.add(lineKeyOf(gi, ci, li)));
      } else {
        next.delete(cKey);
        ch.urls.forEach((_, li) => next.delete(lineKeyOf(gi, ci, li)));
      }
      return next;
    });
  };

  /** 勾选线路后同步频道态：全部线路勾选才勾选频道，全部取消则频道也取消 */
  const toggleLine = (gi: number, ci: number, li: number, checked: boolean) => {
    const urls = viewGroups[gi]?.channels[ci]?.urls ?? [];
    setSelected((prev) => {
      const next = new Set(prev);
      const lKey = lineKeyOf(gi, ci, li);
      if (checked) next.add(lKey);
      else next.delete(lKey);
      const cKey = keyOf(gi, ci);
      if (urls.length > 0 && urls.every((_, i) => next.has(lineKeyOf(gi, ci, i)))) {
        next.add(cKey);
      } else {
        next.delete(cKey);
      }
      return next;
    });
  };

  /** 分组表头全选只作用于频道行，但连带勾选其下全部线路 */
  const groupKeys = (gi: number) => viewGroups[gi]?.channels.map((_, ci) => keyOf(gi, ci)) ?? [];

  const toggleGroup = (gi: number, checked: boolean) => {
    const channels = viewGroups[gi]?.channels ?? [];
    setSelected((prev) => {
      const next = new Set(prev);
      channels.forEach((ch, ci) => {
        const cKey = keyOf(gi, ci);
        if (checked) {
          next.add(cKey);
          ch.urls.forEach((_, li) => next.add(lineKeyOf(gi, ci, li)));
        } else {
          next.delete(cKey);
          ch.urls.forEach((_, li) => next.delete(lineKeyOf(gi, ci, li)));
        }
      });
      return next;
    });
  };

  const groupCheckState = (gi: number): boolean | "indeterminate" => {
    const keys = groupKeys(gi);
    const count = keys.filter((k) => selected.has(k)).length;
    if (count === 0) return false;
    return count === keys.length ? true : "indeterminate";
  };

  /** 频道行的检测结果：聚合该频道已检测的子线路 */
  const channelResults = (gi: number, ci: number, urls: LiveLine[]) =>
    urls
      .map((_, li) => checkResults[lineKeyOf(gi, ci, li)])
      .filter((r): r is LiveLineCheckResult => r !== undefined);

  const renameGroup = (gi: number, name: string) => {
    setDraft((prev) => prev?.map((g, i) => (i === gi ? { ...g, name } : g)) ?? null);
  };

  const renameChannel = (gi: number, ci: number, name: string) => {
    setDraft(
      (prev) =>
        prev?.map((g, i) =>
          i === gi
            ? {
                ...g,
                channels: g.channels.map((ch, j) => (j === ci ? { ...ch, name } : ch)),
              }
            : g,
        ) ?? null,
    );
  };

  const doImport = async () => {
    if (!draft || importing) return;
    const chosen = draft.flatMap((g, gi) => {
      const channels = g.channels.filter((_, ci) => selected.has(keyOf(gi, ci)));
      return channels.length ? [{ ...g, channels }] : [];
    });
    if (chosen.length === 0) return notify.error("请至少勾选一个频道");
    setImporting(true);
    try {
      const res = await fetch(`/api/external-live-sources/${id}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groups: chosen }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        groupsCreated?: number;
        channelsCreated?: number;
        urlsMerged?: number;
        duplicateSkipped?: ImportSkippedDuplicate[];
        error?: string;
      };
      if (!res.ok) return notify.error(body.error ?? "导入失败");
      const skipped = body.duplicateSkipped?.length ?? 0;
      const message = `导入完成：新建 ${body.groupsCreated} 组、${body.channelsCreated} 频道，合并 ${body.urlsMerged} 路${
        skipped > 0 ? `；跳过 ${skipped}（已存在）` : ""
      }`;
      notify.dismissAll();
      if (skipped > 0) notify.warning(message, { duration: 1500 });
      else notify.success(message, { duration: 1500 });
      setSkipSummary(body.duplicateSkipped ?? []);
      setSkipDetailsOpen(false);
      setSelected(new Set());
      await load();
    } finally {
      setImporting(false);
    }
  };

  const channelColumns = (gi: number): ColumnDef<ChannelCellRow>[] => [
    {
      id: "expand",
      header: () => null,
      cell: ({ row }) => {
        if (row.original.kind === "line") return null;
        return (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={row.getIsExpanded() ? "收起线路" : "展开线路"}
            onClick={() => row.toggleExpanded()}
          >
            <ChevronDown
              className={cn(
                "size-4 -rotate-90 text-muted-foreground transition-transform",
                row.getIsExpanded() && "rotate-0",
              )}
            />
          </Button>
        );
      },
      enableSorting: false,
      enableHiding: false,
      meta: { className: "w-12" },
    },
    {
      id: "select",
      header: () => (
        <Checkbox
          checked={groupCheckState(gi)}
          onCheckedChange={(v) => toggleGroup(gi, v === true)}
          aria-label={`选择分组 ${gi + 1} 全部频道`}
          className="translate-y-0.5"
        />
      ),
      cell: ({ row }) => {
        if (row.original.kind === "line") {
          const node = row.original;
          const lKey = rowKey(node);
          return (
            <Checkbox
              checked={selected.has(lKey)}
              onCheckedChange={(v) => toggleLine(node.gi, node.ci, node.li, v === true)}
              aria-label={`选择线路 ${node.line.name ?? node.line.url}`}
            />
          );
        }
        const { ch, ci } = row.original;
        return (
          <Checkbox
            checked={channelCheckState(gi, ci)}
            onCheckedChange={(v) => toggleChannel(gi, ci, v === true)}
            aria-label={`选择频道 ${ch.name}`}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
      meta: { className: columnWidth.select },
    },
    {
      id: "name",
      header: "频道名 / 线路",
      cell: ({ row }) => {
        if (row.original.kind === "line") {
          const { line, li } = row.original;
          return (
            <span className="block pl-4 text-sm text-muted-foreground" title={line.url}>
              {line.name ?? `线路 ${li + 1}`}
            </span>
          );
        }
        const { ch, ci } = row.original;
        return (
          <EditableName
            value={ch.name}
            onValueChange={(v) => renameChannel(gi, ci, v)}
            label={`频道名 ${gi + 1}-${ci + 1}`}
            className="w-full text-sm"
            inputClassName="w-full min-w-0 rounded-base border border-border bg-muted px-2 py-1 text-sm focus:outline-none"
          />
        );
      },
      meta: { className: columnWidth.wide },
    },
    {
      id: "urls",
      header: "线路",
      cell: ({ row }) => {
        if (row.original.kind === "line") {
          return (
            <span
              className="block truncate font-mono text-xs text-muted-foreground"
              title={row.original.line.url}
            >
              {row.original.line.url}
            </span>
          );
        }
        return (
          <span className="text-sm tabular-nums text-muted-foreground">
            {row.original.ch.urls.length} 路
          </span>
        );
      },
      meta: { className: columnWidth.address },
    },
    {
      id: "check",
      header: "检测结果",
      cell: ({ row }) => {
        if (row.original.kind === "line") {
          const node = row.original;
          const lKey = rowKey(node);
          const result = checkResults[lKey];
          if (checkingKey === lKey) {
            return <span className="text-xs text-muted-foreground">检测中…</span>;
          }
          if (!result) {
            return <span className="text-xs text-muted-foreground">未检测</span>;
          }
          return <ConnectivityBadge ok={result.ok} className="tabular-nums" />;
        }
        const { ch, ci } = row.original;
        const cKey = keyOf(gi, ci);
        const results = channelResults(gi, ci, ch.urls);
        if (checkingKey === cKey) {
          return <span className="text-xs text-muted-foreground">检测中…</span>;
        }
        if (results.length === 0) {
          return <span className="text-xs text-muted-foreground">未检测</span>;
        }
        return (
          <ConnectivitySummaryBadge
            okCount={results.filter((r) => r.ok).length}
            total={results.length}
            className="tabular-nums"
          />
        );
      },
      meta: { className: columnWidth.compact },
    },
    {
      id: "actions",
      header: () => null,
      cell: ({ row }) => {
        if (row.original.kind === "line") {
          const node = row.original;
          const lKey = rowKey(node);
          return (
            <DataTableRowActions
              label={`操作线路 ${node.line.name ?? node.line.url}`}
              actions={[
                {
                  label: "检测",
                  icon: Activity,
                  disabled: checkingKey === lKey,
                  onSelect: () => void doCheckLines([lKey], [node.line], lKey),
                },
              ]}
            />
          );
        }
        const { ch, ci } = row.original;
        const cKey = keyOf(gi, ci);
        return (
          <DataTableRowActions
            label={`操作 ${ch.name}`}
            actions={[
              {
                label: "检测线路",
                icon: Activity,
                disabled: checkingKey === cKey || ch.urls.length === 0,
                onSelect: () =>
                  void doCheckLines(
                    ch.urls.map((_, li) => lineKeyOf(gi, ci, li)),
                    ch.urls,
                    cKey,
                  ),
              },
            ]}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
      meta: { className: columnWidth.actions },
    },
  ];

  return (
    <div className="flex flex-col gap-4 pb-24 sm:gap-6">
      <PageHeader
        title={`外部直播源：${source?.name ?? "加载中"}`}
        description="查看最近快照解析结果；组名与频道名悬浮点编辑图标即可修改，展开频道可逐条勾选/检测线路，勾选后可导入。点「更新」才会联网抓取订阅地址。"
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                window.location.hash = "#/externalLiveSources";
              }}
            >
              <ArrowLeft />
              返回
            </Button>
            <Button onClick={() => void doRefresh()} disabled={refreshing}>
              {refreshing ? <Spinner className="py-0" /> : <RefreshCw />}
              更新
            </Button>
          </>
        }
      />

      {skipSummary.length > 0 && (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertDescription className="flex flex-col items-start gap-2">
            <span>
              按线路地址精确比对，跳过 {skipSummary.length} 条已存在线路，未覆盖已有频道。
            </span>
            <Button variant="outline" size="sm" onClick={() => setSkipDetailsOpen((v) => !v)}>
              {skipDetailsOpen ? "收起已存在条目" : "查看已存在条目"}
            </Button>
            {skipDetailsOpen && (
              <ul className="max-h-60 w-full space-y-1 overflow-auto text-xs">
                {skipSummary.map((d, i) => (
                  <li
                    key={`${d.field}-${d.value}-${d.existingId}-${i}`}
                    className="break-all font-mono"
                  >
                    {formatImportSkipDetail(d)}
                  </li>
                ))}
              </ul>
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* 基本信息：一行流式展示，与「外部配置源详情」一致 */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>订阅地址：</span>
        {source ? <ExternalLink href={source.url} /> : "—"}
        <Badge variant="outline">
          {source?.category ? EXTERNAL_LIVE_CATEGORY_LABELS[source.category] : "未识别"}
        </Badge>
        <span>更新时间：{source?.fetchedAt ?? "—"}</span>
      </div>

      {/* 查看原文：默认收起的折叠区 */}
      <CollapsibleSection
        title="查看原文"
        hint={snapshot === null ? "还没有拉取过快照" : undefined}
        open={openRaw}
        onOpenChange={setOpenRaw}
      >
        {snapshot === null ? (
          <StateEmpty compact description="点「更新」联网抓取订阅地址后查看" />
        ) : (
          <CodeBlock className="rounded-none border-0">
            <CodeBlockActions>
              <CodeBlockCopyButton value={snapshot} />
            </CodeBlockActions>
            <CodeBlockContent className="max-h-(--code-view-max-height)">
              {snapshot}
            </CodeBlockContent>
          </CodeBlock>
        )}
      </CollapsibleSection>

      {refreshing && <Spinner />}

      {/* 解析结果区 */}
      {parsed && (
        <section className="flex flex-col gap-3">
          <Separator />
          {parsed.warnings.length > 0 && (
            <Alert variant="warning">
              <AlertTriangle />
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
                      <span className="font-medium">跳过 {parsed.warnings.length} 条</span>
                      <ChevronDown className="ml-auto size-4 shrink-0 -rotate-90 transition-transform group-data-[state=open]/collapsible:rotate-0" />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <ul className="mt-1 max-h-60 list-disc overflow-auto pl-4">
                      {parsed.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </CollapsibleContent>
                </Collapsible>
              </div>
            </Alert>
          )}
          {viewGroups.length === 0 ? (
            <StateEmpty description="未解析出任何频道" />
          ) : (
            <div className="divide-y divide-border rounded-base border border-border">
              {viewGroups.map((g, gi) => {
                const groupExpanded = expandedGroups.has(gi);
                return (
                  <Collapsible
                    key={gi}
                    open={groupExpanded}
                    onOpenChange={(open) =>
                      setExpandedGroups((prev) => {
                        const next = new Set(prev);
                        if (open) next.add(gi);
                        else next.delete(gi);
                        return next;
                      })
                    }
                    className="group/collapsible"
                  >
                    <div className="flex items-center gap-2 px-2 py-1.5">
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          aria-label={`切换频道组 ${g.name}`}
                          className="flex size-6 shrink-0 items-center justify-center rounded-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <ChevronDown className="size-4 -rotate-90 text-muted-foreground transition-transform group-data-[state=open]/collapsible:rotate-0" />
                        </button>
                      </CollapsibleTrigger>
                      <EditableName
                        value={g.name}
                        onValueChange={(v) => renameGroup(gi, v)}
                        label={`频道组名 ${gi + 1}`}
                        className="min-w-0 flex-1 text-sm font-semibold text-muted-foreground"
                        inputClassName="w-full min-w-0 rounded-base border border-border bg-muted px-2 py-1 text-sm font-semibold focus:outline-none"
                      />
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {g.channels.length} 频道
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        已选 {groupKeys(gi).filter((k) => selected.has(k)).length}
                      </span>
                      {g.password && (
                        <span className="shrink-0 text-xs text-subtle">密码：{g.password}</span>
                      )}
                    </div>
                    <CollapsibleContent className="border-t border-border px-2 py-2">
                      <ChannelTable
                        rows={g.channels.map((ch, ci) => ({
                          kind: "channel" as const,
                          ch,
                          gi,
                          ci,
                          subRows: ch.urls.map((line, li) => ({
                            kind: "line" as const,
                            gi,
                            ci,
                            li,
                            line,
                          })),
                        }))}
                        columns={channelColumns(gi)}
                      />
                    </CollapsibleContent>
                  </Collapsible>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 勾选后的悬浮批量操作气泡 */}
      {selected.size > 0 && (
        <div className="fixed bottom-6 left-1/2 z-popover flex -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-popover px-4 py-2 shadow-lg">
          <span className="text-sm font-medium tabular-nums">已选 {selected.size}</span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            清空
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void doCheckSelected()}
            disabled={checkingSelected}
          >
            {checkingSelected && <Spinner className="py-0" />}
            批量检测线路
          </Button>
          <Button size="sm" onClick={() => void doImport()} disabled={importing}>
            {importing && <Spinner className="py-0" />}
            导入勾选
          </Button>
        </div>
      )}
    </div>
  );
}

export default function ExternalLiveSourceDetail(
  props: ComponentProps<typeof ExternalLiveSourceDetailPage>,
) {
  return (
    <PageShell>
      <ExternalLiveSourceDetailPage {...props} />
    </PageShell>
  );
}
