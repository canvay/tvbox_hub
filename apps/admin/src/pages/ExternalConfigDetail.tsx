import type { ComponentProps } from "react";
import { useCallback, useEffect, useState } from "react";
import {
  CollapsibleSection,
  formatImportSkipDetails,
  notify,
  PageHeader,
  StateEmpty,
  StateLoading,
  StateError,
  ConfirmDialog,
  JsonViewThemed,
} from "@/components/common";
import { ArrowLeft, RefreshCw, TriangleAlert } from "lucide-react";
import type { ExternalConfig, ImportSkippedDuplicate } from "@tvbox-hub/shared";
import { formatImportSkipDetail, parseLooseJson } from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import { Separator } from "@/components/ui/separator";
import { ExternalLink } from "@/components/external-link";
import {
  ParsedBlocks,
  submitParsedImport,
  type ParsedSelection,
  type ParsedSets,
  type PreviewEntry,
  type PreviewLive,
  type PreviewParse,
  type PreviewSpider,
} from "@/components/parsed-blocks";

interface ParsedResponse extends ParsedSets {
  warnings: string[];
  via: string | null;
  fetchedAt: string | null;
}

/** 外部数据源详情页：只读已存快照 + 从快照解析出的配置块，显式「重新拉取」才联网 */
function ExternalConfigDetailPage({
  id,
  onBack,
  onTitleChange,
}: {
  id: number;
  onBack: () => void;
  onTitleChange: (title: string | null) => void;
}) {
  const [record, setRecord] = useState<ExternalConfig | null>(null);
  const [jsonText, setJsonText] = useState<string | null>(null);
  const [jsonVia, setJsonVia] = useState<string | null>(null);
  const [jsonFetchedAt, setJsonFetchedAt] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshOpen, setRefreshOpen] = useState(false);
  const [openJson, setOpenJson] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [importing, setImporting] = useState(false);
  const [skipSummary, setSkipSummary] = useState<ImportSkippedDuplicate[]>([]);
  const [skipDetailsOpen, setSkipDetailsOpen] = useState(false);

  const loadRaw = useCallback(async () => {
    const res = await fetch(`/api/external-configs/${id}/raw`);
    const body = (await res.json().catch(() => ({}))) as {
      text?: string | null;
      via?: string | null;
      fetchedAt?: string | null;
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? `读取失败（HTTP ${res.status}）`);
    setJsonText(body.text ?? null);
    setJsonVia(body.via ?? null);
    setJsonFetchedAt(body.fetchedAt ?? null);
  }, [id]);

  const loadParsed = useCallback(async () => {
    const res = await fetch(`/api/external-configs/${id}/parsed`);
    const body = (await res.json().catch(() => ({}))) as ParsedResponse & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `解析失败（HTTP ${res.status}）`);
    setParsed(body);
  }, [id]);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const [listRes, rawRes, parsedRes] = await Promise.all([
          fetch("/api/external-configs"),
          fetch(`/api/external-configs/${id}/raw`),
          fetch(`/api/external-configs/${id}/parsed`),
        ]);
        if (!listRes.ok) throw new Error("无法读取外部数据源列表");
        const list = (await listRes.json()) as { items: ExternalConfig[] };
        const found = list.items.find((item) => item.id === id) ?? null;
        if (!active) return;
        if (!found) {
          setError("外部数据源不存在");
          return;
        }
        setRecord(found);
        onTitleChange(found.name);
        const raw = (await rawRes.json().catch(() => ({}))) as {
          text?: string | null;
          via?: string | null;
          fetchedAt?: string | null;
          error?: string;
        };
        if (rawRes.ok) {
          setJsonText(raw.text ?? null);
          setJsonVia(raw.via ?? null);
          setJsonFetchedAt(raw.fetchedAt ?? null);
        }
        const parsedBody = (await parsedRes.json().catch(() => ({}))) as ParsedResponse & {
          error?: string;
        };
        if (parsedRes.ok) setParsed(parsedBody);
      } catch (err) {
        if (active) setError(String((err as Error).message ?? err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, onTitleChange]);

  async function refresh() {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/external-configs/${id}/raw`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `抓取失败（HTTP ${res.status}）`);
      await Promise.all([loadRaw(), loadParsed()]);
      setEpoch((n) => n + 1);
      notify.success("已重新拉取并更新配置原文");
    } catch (err) {
      notify.error(String((err as Error).message ?? err));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleImport(selection: ParsedSelection) {
    if (!parsed) return;
    setImporting(true);
    try {
      const result = await submitParsedImport(selection, parsed, { type: "external-config", id });
      const added =
        result.imported +
        result.livesImported +
        (result.groupsCreated ?? 0) +
        (result.channelsCreated ?? 0) +
        result.parsesImported +
        result.spidersImported;
      const skipped = result.duplicateSkipped.length;
      const message = `导入完成：新增 ${added}，跳过 ${skipped}（已存在）`;
      const description = formatImportSkipDetails(result.duplicateSkipped);
      if (skipped > 0) notify.warning(message, description);
      else notify.success(message);
      setSkipSummary(result.duplicateSkipped);
      setSkipDetailsOpen(false);
      await loadParsed();
      setEpoch((n) => n + 1);
    } catch (err) {
      notify.error(String((err as Error).message ?? err));
    } finally {
      setImporting(false);
    }
  }

  if (loading) {
    return (
      <div className="py-16 text-center">
        <StateLoading rows={6} />
      </div>
    );
  }

  if (error || !record) {
    return (
      <div className="flex flex-col gap-4 sm:gap-6">
        <PageHeader
          title="外部数据源详情"
          actions={
            <Button variant="ghost" onClick={onBack}>
              <ArrowLeft />
              返回
            </Button>
          }
        />
        <StateError message={error ?? "外部数据源不存在"} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title={`外部数据源详情 · ${record.name}`}
        actions={
          <>
            <Button variant="ghost" onClick={onBack}>
              <ArrowLeft />
              返回
            </Button>
            <Button disabled={refreshing} onClick={() => setRefreshOpen(true)}>
              <RefreshCw />
              更新
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>配置地址：</span>
          <ExternalLink href={record.url} />
          {jsonVia && <Badge variant="outline">来源：{jsonVia}</Badge>}
          {jsonFetchedAt && (
            <span>最近拉取：{new Date(jsonFetchedAt).toLocaleString("zh-CN")}</span>
          )}
        </div>

        {/* 查看原文：默认收起的折叠区，与「外部直播源」详情一致 */}
        <CollapsibleSection
          title="配置原文"
          hint={jsonText === null ? "还没有拉取过快照" : undefined}
          open={openJson}
          onOpenChange={setOpenJson}
        >
          {jsonText === null ? (
            <StateEmpty compact description="还没有拉取过配置原文，点「重新拉取」获取" />
          ) : (
            (() => {
              try {
                const value = parseLooseJson(jsonText) as object;
                return (
                  <div
                    data-testid="detail-config-json"
                    className="max-h-(--code-view-max-height) overflow-auto rounded-none bg-muted p-4 text-xs"
                  >
                    <JsonViewThemed
                      value={value}
                      displayDataTypes={false}
                      shortenTextAfterLength={80}
                    />
                  </div>
                );
              } catch {
                return (
                  <CodeBlock data-testid="detail-config-json" className="rounded-none border-0">
                    <CodeBlockContent className="max-h-(--code-view-max-height)">
                      {jsonText.slice(0, 20_000)}
                    </CodeBlockContent>
                  </CodeBlock>
                );
              }
            })()
          )}
        </CollapsibleSection>

        {jsonText === null ? (
          <Alert variant="info">
            <AlertDescription>
              该外部数据源还没有配置原文，点右上角「重新拉取」后即可查看解析内容。
            </AlertDescription>
          </Alert>
        ) : parsed ? (
          <>
            <Separator />
            {skipSummary.length >= 10 && (
              <Alert variant="warning">
                <TriangleAlert />
                <AlertDescription className="flex flex-col items-start gap-2">
                  <span>
                    本次导入按接口地址 / 站点地址 / 线路地址精确比对，跳过 {skipSummary.length}{" "}
                    条已存在数据，未覆盖已有条目。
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
            <ParsedBlocks
              key={epoch}
              variant="detail"
              sites={parsed.sites as PreviewEntry[]}
              lives={parsed.lives as PreviewLive[]}
              builtinLiveGroups={parsed.builtinLiveGroups ?? []}
              parses={parsed.parses as PreviewParse[]}
              spiders={parsed.spiders as PreviewSpider[]}
              warnings={parsed.warnings}
              onImport={(selection) => void handleImport(selection)}
              importing={importing}
              rawText={jsonText}
            />
          </>
        ) : null}

        <ConfirmDialog
          open={refreshOpen}
          onOpenChange={setRefreshOpen}
          title="重新拉取配置原文？"
          description={`将按「${record.name}」的地址重新抓取配置，并覆盖已保存的快照与解析结果。此操作不会改动已导入的站点。`}
          confirmLabel="确认拉取"
          destructive={false}
          onConfirm={() => void refresh()}
        />
      </div>
    </div>
  );
}

export default function ExternalConfigDetail(
  props: ComponentProps<typeof ExternalConfigDetailPage>,
) {
  return <ExternalConfigDetailPage {...props} />;
}
