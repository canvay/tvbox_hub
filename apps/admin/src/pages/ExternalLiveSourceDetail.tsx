import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { notify, StateEmpty } from "@/components/common";
import { Activity, ArrowLeft, ChevronDown, RefreshCw } from "lucide-react";
import {
  EXTERNAL_LIVE_CATEGORY_LABELS,
  type ExternalLiveSource,
  type ExternalLiveSourceCheckResult,
  type LiveLine,
  type LiveLineCheckResult,
  type ParsedLiveGroup,
} from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ExternalLink } from "@/components/external-link";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface ParsedResult {
  groups: ParsedLiveGroup[];
  warnings: string[];
  via: string | null;
  fetchedAt: string | null;
}

const keyOf = (gi: number, ci: number) => `${gi}:${ci}`;

/** 可折叠分块标题：与「外部数据源详情」一致——chevron 折叠指示 + 标签（数量）+ 已选数 */
function BlockHeader({
  label,
  count,
  selectedCount,
  hint,
  open,
  onToggle,
  toggleLabel,
  accessory,
}: {
  label: string;
  count?: number;
  selectedCount?: number;
  hint?: string;
  open: boolean;
  onToggle: () => void;
  toggleLabel?: string;
  accessory?: ReactNode;
}) {
  return (
    <div className="flex w-full items-center gap-2 rounded-base px-2 py-1.5 hover:bg-muted">
      <button
        type="button"
        aria-expanded={open}
        aria-label={toggleLabel ?? label}
        onClick={onToggle}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-base text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
        />
        <span className="truncate text-sm font-semibold text-muted-foreground">
          {label}
          {count !== undefined ? `（${count}）` : ""}
        </span>
      </button>
      {accessory}
      {hint && <span className="shrink-0 text-xs text-subtle">{hint}</span>}
      {selectedCount !== undefined && (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          已选 {selectedCount}
        </span>
      )}
    </div>
  );
}

/** 外部直播源详情：进入即只读解析快照 + 编辑态改名并勾选导入 */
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
  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState<ParsedLiveGroup[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<number>>(new Set());
  const [linesFor, setLinesFor] = useState<{
    key: string;
    name: string;
    urls: LiveLine[];
  } | null>(null);
  const [checkingKey, setCheckingKey] = useState<string | null>(null);
  const [checkResults, setCheckResults] = useState<Record<string, LiveLineCheckResult[]>>({});
  const [openSnapshot, setOpenSnapshot] = useState(false);
  const [openWarnings, setOpenWarnings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<ExternalLiveSourceCheckResult | null>(null);

  /** 解析结果视为不可变快照；每次解析后把编辑态/勾选/展开全部复位 */
  const applyParsed = useCallback((body: ParsedResult) => {
    setParsed(body);
    setEditMode(false);
    setDraft(null);
    setSelected(new Set());
    // 所有分块默认收起
    setExpandedGroups(new Set());
    setLinesFor(null);
    setCheckResults({});
    setCheckingKey(null);
    setOpenSnapshot(false);
    setOpenWarnings(false);
  }, []);

  const load = useCallback(async () => {
    try {
      // 只读本地快照：原文与解析结果并行读取，均不联网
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

  const doCheck = async () => {
    setChecking(true);
    try {
      const res = await fetch(`/api/external-live-sources/${id}/check`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as ExternalLiveSourceCheckResult & {
        error?: string;
      };
      if (!res.ok) return notify.error(body.error ?? "检测失败");
      setCheckResult(body);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "检测失败");
    } finally {
      setChecking(false);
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

  /** 进入编辑态：从不可变解析结果克隆一份草稿，所有改名只改草稿 */
  const enterEdit = () => {
    if (!parsed) return;
    setDraft(
      parsed.groups.map((g) => ({
        name: g.name,
        ...(g.password ? { password: g.password } : {}),
        channels: g.channels.map((ch) => ({
          name: ch.name,
          urls: ch.urls.map((u) => ({ ...u })),
        })),
      })),
    );
    setEditMode(true);
    setSelected(new Set());
  };

  /** 退出导入：丢弃草稿与勾选，回到只读快照（不改后端） */
  const exitEdit = () => {
    setEditMode(false);
    setDraft(null);
    setSelected(new Set());
  };

  const viewGroups = editMode && draft ? draft : (parsed?.groups ?? []);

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

  const toggleIn = <T,>(setter: Dispatch<SetStateAction<Set<T>>>, key: T) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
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
    if (!editMode || !draft) return;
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
      exitEdit();
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              window.location.hash = "#/externalLiveSources";
            }}
          >
            <ArrowLeft />
            返回
          </Button>
          外部直播源：{source?.name ?? "加载中"}
        </CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void doRefresh()} disabled={busy}>
            <RefreshCw />
            重新拉取
          </Button>
          <Button variant="secondary" onClick={() => void doCheck()} disabled={checking}>
            测试连通性
          </Button>
          <Button
            variant={editMode ? "secondary" : "default"}
            onClick={editMode ? exitEdit : enterEdit}
            disabled={busy || (!editMode && !parsed)}
          >
            {editMode ? "退出导入" : "开始导入"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {source && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>
              订阅地址：<ExternalLink href={source.url} />
            </span>
            <span>
              分类：
              {source.category ? EXTERNAL_LIVE_CATEGORY_LABELS[source.category] : "未识别"}
            </span>
            {source.fetchedAt && <span>最近抓取：{source.fetchedAt}</span>}
          </div>
        )}
        {checkResult && (
          <div
            className={`flex items-center gap-2 rounded-base border px-3 py-2 text-sm ${
              checkResult.ok
                ? "border-ok bg-ok-soft text-ok"
                : "border-danger bg-danger-soft text-danger"
            }`}
          >
            {checkResult.ok
              ? `连通 · ${checkResult.latencyMs}ms`
              : `不通${checkResult.reason ? ` · ${checkResult.reason}` : ""}`}
          </div>
        )}
        <Alert variant="info">
          <AlertDescription>
            查看与解析只读最近快照、不联网。只有点「重新拉取」才会抓取订阅地址。
          </AlertDescription>
        </Alert>

        <section className="rounded-base border border-border">
          <BlockHeader
            label="快照原文"
            open={openSnapshot}
            onToggle={() => setOpenSnapshot((o) => !o)}
            hint="已保存快照，可展开查看"
          />
          {openSnapshot &&
            (snapshot === null ? (
              <p className="px-3 py-4 text-sm text-subtle">还没有拉取过快照，点「重新拉取」获取</p>
            ) : (
              <Textarea readOnly value={snapshot} rows={12} className="font-mono text-xs" />
            ))}
        </section>

        {busy && <Spinner />}

        {parsed && (
          <div className="flex flex-col gap-3">
            {parsed.warnings.length > 0 && (
              <section className="rounded-base border border-border">
                <BlockHeader
                  label="跳过条目"
                  count={parsed.warnings.length}
                  open={openWarnings}
                  onToggle={() => setOpenWarnings((o) => !o)}
                />
                {openWarnings && (
                  <ul className="flex flex-col gap-1 px-3 py-2 text-xs text-muted-foreground">
                    {parsed.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {parsed.groups.length === 0 ? (
              <StateEmpty description="未解析出任何频道" />
            ) : (
              <>
                {editMode ? (
                  <div className="flex flex-wrap items-center gap-3 rounded-base border border-border px-3 py-2">
                    <span className="text-xs text-muted-foreground">
                      改名后勾选要导入的频道，频道组名决定导入归属
                    </span>
                    <Button
                      className="ml-auto"
                      onClick={() => void doImport()}
                      disabled={busy || selected.size === 0}
                    >
                      导入勾选频道（{selected.size}）
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    点「开始导入」可改名并勾选导入频道。
                  </p>
                )}

                {viewGroups.map((g, gi) => {
                  const groupExpanded = expandedGroups.has(gi);
                  return (
                    <section key={gi} className="rounded-base border border-border">
                      <BlockHeader
                        label={editMode ? "频道组" : g.name}
                        count={g.channels.length}
                        selectedCount={
                          editMode
                            ? groupKeys(gi).filter((k) => selected.has(k)).length
                            : undefined
                        }
                        hint={g.password ? `密码：${g.password}` : undefined}
                        open={groupExpanded}
                        onToggle={() => toggleIn(setExpandedGroups, gi)}
                        toggleLabel={`切换频道组 ${g.name}`}
                        accessory={
                          editMode ? (
                            <div className="flex shrink-0 items-center gap-2">
                              <Checkbox
                                checked={groupCheckState(gi)}
                                onCheckedChange={(v) => toggleGroup(gi, v === true)}
                                aria-label={`选择分组 ${g.name} 全部频道`}
                              />
                              <input
                                className="w-40 rounded-base border border-border bg-surface px-2 py-1 text-sm"
                                value={g.name}
                                aria-label={`频道组名 ${gi + 1}`}
                                onChange={(e) => renameGroup(gi, e.target.value)}
                              />
                            </div>
                          ) : undefined
                        }
                      />

                      {groupExpanded && (
                        <Table className="table-fixed">
                          <TableHeader>
                            <TableRow>
                              {editMode && <TableHead className="w-[6%]">选择</TableHead>}
                              <TableHead className="w-[24%]">频道名</TableHead>
                              <TableHead className="w-[38%]">线路</TableHead>
                              <TableHead className="w-[19%]">检测结果</TableHead>
                              <TableHead className="w-[13%]">操作</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {g.channels.map((ch, ci) => {
                              const key = keyOf(gi, ci);
                              return (
                                <TableRow key={ci}>
                                  {editMode && (
                                    <TableCell>
                                      <Checkbox
                                        checked={selected.has(key)}
                                        onCheckedChange={(v) => toggle(key, v === true)}
                                        aria-label={`选择频道 ${ch.name}`}
                                      />
                                    </TableCell>
                                  )}
                                  <TableCell>
                                    {editMode ? (
                                      <input
                                        className="w-full min-w-0 rounded-base border border-border bg-surface px-2 py-1 text-sm"
                                        value={ch.name}
                                        aria-label={`频道名 ${gi + 1}-${ci + 1}`}
                                        onChange={(e) => renameChannel(gi, ci, e.target.value)}
                                      />
                                    ) : (
                                      <span className="font-medium">{ch.name}</span>
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    <Button
                                      variant="link"
                                      size="sm"
                                      className="max-w-full justify-start"
                                      aria-label={`查看 ${ch.name} 的线路`}
                                      onClick={() =>
                                        setLinesFor({ key, name: ch.name, urls: ch.urls })
                                      }
                                    >
                                      <span className="truncate">
                                        {ch.urls[0]
                                          ? ch.urls[0].name
                                            ? `${ch.urls[0].url}$${ch.urls[0].name}`
                                            : ch.urls[0].url
                                          : "无线路"}
                                      </span>
                                      {ch.urls.length > 1 && (
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                          +{ch.urls.length - 1}
                                        </span>
                                      )}
                                    </Button>
                                  </TableCell>
                                  <TableCell>
                                    {(() => {
                                      const results = checkResults[key];
                                      if (checkingKey === key) {
                                        return (
                                          <span className="text-xs text-muted-foreground">检测中…</span>
                                        );
                                      }
                                      if (!results) {
                                        return <span className="text-xs text-muted-foreground">未检测</span>;
                                      }
                                      const details = results
                                        .map(
                                          (r, i) =>
                                            `${r.name ?? `线路${i + 1}`} ${r.ok ? "连通" : "不通"}`,
                                        )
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
                                    })()}
                                  </TableCell>
                                  <TableCell>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      disabled={checkingKey === key}
                                      aria-label={`检测 ${ch.name} 线路`}
                                      onClick={() => void doCheckLines(key, ch.urls)}
                                    >
                                      <Activity />
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      )}
                    </section>
                  );
                })}
              </>
            )}
          </div>
        )}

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
      </CardContent>
    </Card>
  );
}


export default function ExternalLiveSourceDetail(props: ComponentProps<typeof ExternalLiveSourceDetailPage>) {
  return (
    <PageShell>
      <ExternalLiveSourceDetailPage {...props} />
    </PageShell>
  );
}
