import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, CircleAlert, RefreshCw } from "lucide-react";
import JSONView from "@uiw/react-json-view";
import { lightTheme } from "@uiw/react-json-view/light";
import type { ExternalConfig } from "@tvbox-hub/shared";
import { parseLooseJson } from "@tvbox-hub/shared";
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
import { Spinner } from "@/components/ui/spinner";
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
import { cn } from "@/lib/utils";

interface ParsedResponse extends ParsedSets {
  warnings: string[];
  via: string | null;
  fetchedAt: string | null;
}

/** 外部数据源详情页：只读已存快照 + 从快照解析出的配置块，显式「重新拉取」才联网 */
export default function ExternalConfigDetail({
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
      toast.success("已重新拉取并更新配置原文");
    } catch (err) {
      toast.error(String((err as Error).message ?? err));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleImport(selection: ParsedSelection) {
    if (!parsed) return;
    setImporting(true);
    try {
      await submitParsedImport(selection, parsed);
      toast.success("已导入所选条目");
      await loadParsed();
      setEpoch((n) => n + 1);
    } catch (err) {
      toast.error(String((err as Error).message ?? err));
    } finally {
      setImporting(false);
    }
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-16 text-center">
          <Spinner text="正在加载外部数据源详情…" />
        </CardContent>
      </Card>
    );
  }

  if (error || !record) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center gap-2">
          <CardTitle>外部数据源详情</CardTitle>
          <Button variant="secondary" className="ml-auto" onClick={onBack}>
            返回列表
          </Button>
        </CardHeader>
        <CardContent>
          <Alert variant="danger">
            <CircleAlert />
            <AlertDescription>{error ?? "外部数据源不存在"}</AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2">
        <CardTitle>外部数据源详情 · {record.name}</CardTitle>
        <Button variant="secondary" className="ml-auto" onClick={onBack}>
          返回列表
        </Button>
        <Button disabled={refreshing} onClick={() => setRefreshOpen(true)}>
          <RefreshCw />
          重新拉取
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>配置地址：</span>
          <ExternalLink href={record.url} />
          {jsonVia && <Badge variant="outline">来源：{jsonVia}</Badge>}
          {jsonFetchedAt && <span>最近拉取：{new Date(jsonFetchedAt).toLocaleString("zh-CN")}</span>}
        </div>

        {/* 已保存的配置原文：默认折叠，展开限高滚动 */}
        <section className="rounded-base border border-border">
          <button
            type="button"
            aria-expanded={openJson}
            onClick={() => setOpenJson((o) => !o)}
            className="flex w-full cursor-pointer items-center gap-2 rounded-base px-3 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ChevronDown
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform",
                !openJson && "-rotate-90",
              )}
            />
            <span className="text-sm font-semibold text-muted-foreground">配置原文</span>
            <span className="ml-auto text-xs text-subtle">已保存快照，可展开查看</span>
          </button>
          {openJson &&
            (jsonText === null ? (
              <p className="px-3 py-4 text-sm text-subtle">还没有拉取过配置原文，点「重新拉取」获取</p>
            ) : (
              (() => {
                try {
                  const value = parseLooseJson(jsonText) as object;
                  return (
                    <div
                      data-testid="detail-config-json"
                      className="max-h-[26rem] overflow-auto rounded-base bg-muted p-4 text-xs"
                    >
                      <JSONView
                        value={value}
                        displayDataTypes={false}
                        shortenTextAfterLength={80}
                        style={{ ...lightTheme, backgroundColor: "transparent", fontSize: 12 }}
                      />
                    </div>
                  );
                } catch {
                  return (
                    <pre
                      data-testid="detail-config-json"
                      className="max-h-[26rem] overflow-auto rounded-base bg-muted p-4 font-mono text-xs leading-relaxed"
                    >
                      {jsonText.slice(0, 20_000)}
                    </pre>
                  );
                }
              })()
            ))}
        </section>

        {jsonText === null ? (
          <Alert variant="info">
            <AlertDescription>该外部数据源还没有配置原文，点右上角「重新拉取」后即可查看解析内容。</AlertDescription>
          </Alert>
        ) : parsed ? (
          <ParsedBlocks
            key={epoch}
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
        ) : null}
      </CardContent>

      <AlertDialog open={refreshOpen} onOpenChange={setRefreshOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>重新拉取配置原文？</AlertDialogTitle>
            <AlertDialogDescription>
              将按「{record.name}」的地址重新抓取配置，并覆盖已保存的快照与解析结果。此操作不会改动已导入的站点。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void refresh()}>确认拉取</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
