import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState } from "react";
import { DetailField, DetailSection, notify, PageHeader, StateEmpty } from "@/components/common";
import { DataTableRowActions, DataTableView, useDataTable } from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Activity, AlertTriangle, ArrowLeft, ChevronDown, FileText, RefreshCw } from "lucide-react";
import {
  EXTERNAL_LIVE_CATEGORY_LABELS,
  type ExternalLiveSource,
  type LiveLine,
  type LiveLineCheckResult,
  type ParsedLiveGroup,
} from "@tvbox-hub/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ExternalLink } from "@/components/external-link";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface ParsedResult {
  groups: ParsedLiveGroup[];
  warnings: string[];
  via: string | null;
  fetchedAt: string | null;
}

const keyOf = (gi: number, ci: number) => `${gi}:${ci}`;

type ChannelCellRow = {
  ch: ParsedLiveGroup["channels"][number];
  ci: number;
  gi: number;
};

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

/** 频道组内的频道表格：统一走新表格引擎，行数据由调用方按勾选结果传入 */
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
    getRowId: (row) => keyOf(row.gi, row.ci),
  });
  return <DataTableView table={table} tableClassName="table-fixed" />;
}

/** 外部直播源详情：基础信息 + 解析结果；组名/频道名可直接改，勾选后气泡批量操作 */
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
  const [linesFor, setLinesFor] = useState<{
    key: string;
    name: string;
    urls: LiveLine[];
  } | null>(null);
  const [checkingKey, setCheckingKey] = useState<string | null>(null);
  const [checkingSelected, setCheckingSelected] = useState(false);
  const [checkResults, setCheckResults] = useState<Record<string, LiveLineCheckResult[]>>({});
  const [openRaw, setOpenRaw] = useState(false);
  const [busy, setBusy] = useState(false);

  /** 每次解析后重置草稿、勾选、展开与检测结果 */
  const applyParsed = useCallback((body: ParsedResult) => {
    setParsed(body);
    setDraft(cloneGroups(body.groups));
    setSelected(new Set());
    setExpandedGroups(new Set());
    setLinesFor(null);
    setCheckResults({});
    setCheckingKey(null);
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
    setBusy(true);
    try {
      const res = await fetch(`/api/external-live-sources/${id}/raw`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok) return notify.error(body.error ?? "抓取失败");
      notify.success("快照已更新，已自动解析");
      await load();
    } finally {
      setBusy(false);
    }
  };

  /** 检测某频道的全部播放线路；纯探测，不改动频道数据 */
  const doCheckLines = async (key: string, urls: LiveLine[]) => {
    setCheckingKey(key);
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
      setCheckResults((prev) => ({ ...prev, [key]: body.results ?? [] }));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "线路检测失败");
    } finally {
      setCheckingKey(null);
    }
  };

  const viewGroups = draft ?? [];

  /** 一次性检测所有勾选频道的线路，按各频道线路数切分结果 */
  const doCheckSelected = async () => {
    const entries = viewGroups.flatMap((g, gi) =>
      g.channels.map((ch, ci) => ({ key: keyOf(gi, ci), urls: ch.urls })),
    ).filter((e) => selected.has(e.key));
    if (entries.length === 0) return;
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
      const next = { ...checkResults };
      let offset = 0;
      for (const e of entries) {
        next[e.key] = results.slice(offset, offset + e.urls.length);
        offset += e.urls.length;
      }
      setCheckResults(next);
      notify.success(`已检测 ${entries.length} 个频道的线路`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "线路检测失败");
    } finally {
      setCheckingSelected(false);
    }
  };

  const toggle = (key: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const groupKeys = (gi: number) =>
    viewGroups[gi]?.channels.map((_, ci) => keyOf(gi, ci)) ?? [];

  const toggleGroup = (gi: number, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of groupKeys(gi)) {
        if (checked) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  };

  const groupCheckState = (gi: number): boolean | "indeterminate" => {
    const keys = groupKeys(gi);
    const count = keys.filter((k) => selected.has(k)).length;
    if (count === 0) return false;
    return count === keys.length ? true : "indeterminate";
  };

  const renameGroup = (gi: number, name: string) => {
    setDraft((prev) =>
      prev?.map((g, i) => (i === gi ? { ...g, name } : g)) ?? null,
    );
  };

  const renameChannel = (gi: number, ci: number, name: string) => {
    setDraft((prev) =>
      prev?.map((g, i) =>
        i === gi
          ? {
              ...g,
              channels: g.channels.map((ch, j) =>
                j === ci ? { ...ch, name } : ch,
              ),
            }
          : g,
      ) ?? null,
    );
  };

  const doImport = async () => {
    if (!draft) return;
    const chosen = draft.flatMap((g, gi) => {
      const channels = g.channels.filter((_, ci) => selected.has(keyOf(gi, ci)));
      return channels.length ? [{ ...g, channels }] : [];
    });
    if (chosen.length === 0) return notify.error("请至少勾选一个频道");
    setBusy(true);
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
        error?: string;
      };
      if (!res.ok) return notify.error(body.error ?? "导入失败");
      notify.success(
        `导入完成：新建 ${body.groupsCreated} 组、${body.channelsCreated} 频道，合并 ${body.urlsMerged} 路`,
      );
      setSelected(new Set());
      await load();
    } finally {
      setBusy(false);
    }
  };

  const channelColumns = (gi: number): ColumnDef<ChannelCellRow>[] => [
    {
      id: "select",
      header: "选择",
      cell: ({ row }: { row: { original: ChannelCellRow } }) => {
        const key = keyOf(gi, row.original.ci);
        return (
          <Checkbox
            checked={selected.has(key)}
            onCheckedChange={(v) => toggle(key, v === true)}
            aria-label={`选择频道 ${row.original.ch.name}`}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
      meta: { thClassName: "w-[6%]" },
    } as ColumnDef<ChannelCellRow>,
    {
      id: "name",
      header: "频道名",
      cell: ({ row }) => (
        <input
          className="w-full min-w-0 rounded-base border border-transparent bg-transparent px-2 py-1 text-sm hover:border-border focus:border-border focus:bg-surface focus:outline-none"
          value={row.original.ch.name}
          aria-label={`频道名 ${gi + 1}-${row.original.ci + 1}`}
          onChange={(e) => renameChannel(gi, row.original.ci, e.target.value)}
        />
      ),
      meta: { thClassName: "w-[24%]" },
    },
    {
      id: "urls",
      header: "线路",
      cell: ({ row }) => {
        const key = keyOf(gi, row.original.ci);
        return (
          <Button
            variant="link"
            size="sm"
            className="max-w-full justify-start"
            aria-label={`查看 ${row.original.ch.name} 的线路`}
            onClick={() => setLinesFor({ key, name: row.original.ch.name, urls: row.original.ch.urls })}
          >
            <span className="truncate">
              {row.original.ch.urls[0]
                ? row.original.ch.urls[0].name
                  ? `${row.original.ch.urls[0].url}$${row.original.ch.urls[0].name}`
                  : row.original.ch.urls[0].url
                : "无线路"}
            </span>
            {row.original.ch.urls.length > 1 && (
              <span className="shrink-0 text-xs text-muted-foreground">
                +{row.original.ch.urls.length - 1}
              </span>
            )}
          </Button>
        );
      },
      meta: { thClassName: "w-[38%]" },
    },
    {
      id: "check",
      header: "检测结果",
      cell: ({ row }) => {
        const key = keyOf(gi, row.original.ci);
        const results = checkResults[key];
        if (checkingKey === key) {
          return <span className="text-xs text-muted-foreground">检测中…</span>;
        }
        if (!results) {
          return <span className="text-xs text-muted-foreground">未检测</span>;
        }
        const details = results
          .map((r, i) => `${r.name ?? `线路${i + 1}`} ${r.ok ? "连通" : "不通"}`)
          .join("、");
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge
              variant={results.every((r) => r.ok) ? "ok" : "danger"}
              className="tabular-nums"
            >
              {results.filter((r) => r.ok).length}/{results.length} 通
            </Badge>
            <span
              className="max-w-40 truncate text-xs text-muted-foreground"
              title={details}
            >
              {details}
            </span>
          </div>
        );
      },
      meta: { thClassName: "w-[19%]" },
    },
    {
      id: "actions",
      header: "操作",
      cell: ({ row }) => {
        const key = keyOf(gi, row.original.ci);
        return (
          <DataTableRowActions
            label={`操作 ${row.original.ch.name}`}
            actions={[
              {
                label: "检测线路",
                icon: Activity,
                disabled: checkingKey === key,
                onSelect: () => void doCheckLines(key, row.original.ch.urls),
              },
            ]}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
      meta: { thClassName: "w-[13%]" },
    },
  ];

  return (
    <div className="flex flex-col gap-4 pb-24 sm:gap-6">
      <PageHeader
        title={`外部直播源：${source?.name ?? "加载中"}`}
        description="查看最近快照解析结果；组名与频道名可直接修改，勾选后可导入。点「更新」才会联网抓取订阅地址。"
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
            <Button variant="secondary" onClick={() => void doRefresh()} disabled={busy}>
              <RefreshCw />
              更新
            </Button>
          </>
        }
      />

      {/* 基本信息区 */}
      <DetailSection title="基本信息">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <DetailField label="订阅地址">
            <div className="flex min-w-0 items-center gap-1">
              {source ? <ExternalLink href={source.url} /> : "—"}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="查看原文"
                title="查看原文"
                onClick={() => setOpenRaw(true)}
              >
                <FileText />
              </Button>
            </div>
          </DetailField>
          <DetailField label="格式">
            {source?.category ? EXTERNAL_LIVE_CATEGORY_LABELS[source.category] : "未识别"}
          </DetailField>
          <DetailField label="更新时间">{source?.fetchedAt ?? "—"}</DetailField>
        </dl>
      </DetailSection>

      {busy && <Spinner />}

      {/* 解析结果区 */}
      {parsed && (
        <section className="flex flex-col gap-3">
          <div className="text-sm font-semibold text-muted-foreground">
            解析结果（{parsed.groups.length} 组 · {parsed.groups.reduce((n, g) => n + g.channels.length, 0)} 频道）
          </div>
          {parsed.warnings.length > 0 && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertTitle>跳过 {parsed.warnings.length} 条</AlertTitle>
              <AlertDescription>
                <ul className="flex flex-col gap-1">
                  {parsed.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          {viewGroups.length === 0 ? (
            <StateEmpty description="未解析出任何频道" />
          ) : (
            viewGroups.map((g, gi) => {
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
                  className="group/collapsible rounded-base border border-border"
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
                    <input
                      value={g.name}
                      aria-label={`频道组名 ${gi + 1}`}
                      onChange={(e) => renameGroup(gi, e.target.value)}
                      className="min-w-0 flex-1 rounded-base border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-muted-foreground hover:border-border focus:border-border focus:bg-surface focus:outline-none"
                    />
                    <Checkbox
                      checked={groupCheckState(gi)}
                      onCheckedChange={(v) => toggleGroup(gi, v === true)}
                      aria-label={`选择分组 ${g.name} 全部频道`}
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
                  <CollapsibleContent>
                    <ChannelTable
                      rows={g.channels.map((ch, ci) => ({ ch, ci, gi }))}
                      columns={channelColumns(gi)}
                    />
                  </CollapsibleContent>
                </Collapsible>
              );
            })
          )}
        </section>
      )}

      {/* 勾选后的悬浮批量操作气泡 */}
      {selected.size > 0 && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2 shadow-lg">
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
            {checkingSelected ? "检测中…" : "批量检测线路"}
          </Button>
          <Button size="sm" onClick={() => void doImport()} disabled={busy}>
            导入勾选
          </Button>
        </div>
      )}

      {/* 订阅原文弹窗 */}
      <Dialog open={openRaw} onOpenChange={setOpenRaw}>
        <DialogContent className="w-[min(92vw,64rem)]">
          <DialogHeader>
            <DialogTitle>订阅原文</DialogTitle>
          </DialogHeader>
          {snapshot === null ? (
            <p className="py-4 text-sm text-subtle">还没有拉取过快照，点「更新」获取</p>
          ) : (
            <CodeBlock>
              <CodeBlockHeader>
                <CodeBlockTitle>{source?.url ?? "订阅原文"}</CodeBlockTitle>
                <CodeBlockActions>
                  <CodeBlockCopyButton value={snapshot} />
                </CodeBlockActions>
              </CodeBlockHeader>
              <CodeBlockContent className="max-h-[60vh]">{snapshot}</CodeBlockContent>
            </CodeBlock>
          )}
        </DialogContent>
      </Dialog>

      {/* 线路明细：只读弹窗，点击表格中的线路数量打开 */}
      <Dialog
        open={linesFor !== null}
        onOpenChange={(open) => {
          if (!open) setLinesFor(null);
        }}
      >
        <DialogContent className="w-[min(92vw,44rem)]">
          <DialogHeader>
            <DialogTitle>
              {linesFor?.name} 的线路
              <span className="ml-2 text-sm font-normal tabular-nums text-muted-foreground">
                {linesFor?.urls.length ?? 0} 路
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
            {linesFor?.urls.map((u, ui) => {
              const result = linesFor ? checkResults[linesFor.key]?.[ui] : undefined;
              return (
                <div
                  key={ui}
                  className="flex items-center gap-2 rounded-base border border-border bg-surface px-3 py-2 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{u.url}</span>
                  {u.name && (
                    <span className="shrink-0 text-xs text-muted-foreground">{u.name}</span>
                  )}
                  {result && (
                    <Badge variant={result.ok ? "ok" : "danger"} className="shrink-0">
                      {result.ok ? "连通" : `不通${result.reason ? ` · ${result.reason}` : ""}`}
                    </Badge>
                  )}
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ExternalLiveSourceDetail(props: ComponentProps<typeof ExternalLiveSourceDetailPage>) {
  return (
    <PageShell>
      <ExternalLiveSourceDetailPage {...props} />
    </PageShell>
  );
}
