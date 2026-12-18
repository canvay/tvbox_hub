import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState } from "react";
import { notify, StateEmpty, StateLoading } from "@/components/common";
import {
  Activity,
  Braces,
  ChevronDown,
  CircleAlert,
  Download,
  Eye,
  Info,
  Pencil,
  Plus,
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
  ParsedLiveGroup,
  ParsedParseEntry,
  ParsedSiteEntry,
  ParsedSpiderEntry,
  SpiderType,
} from "@tvbox-hub/shared";
import {
  PARSE_TYPES,
  PARSE_TYPE_LABELS,
  SITE_TYPE_LABELS,
  SPIDER_TYPE_SHORT_LABELS,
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
import { TypeTreeFilter } from "@/components/type-tree-filter";
import { ParsedBlocks, submitParsedImport, type ParsedSelection } from "@/components/parsed-blocks";
import ExternalConfigDetail from "@/pages/ExternalConfigDetail";

const URL_PATTERN = /^https?:\/\/.+/i;

type PreviewEntry = ParsedSiteEntry & {
  existing: boolean;
  siteId?: number | null;
  siteName?: string | null;
};
type PreviewLive = ParsedLiveEntry & { sourceExists?: boolean };
type PreviewLiveGroup = ParsedLiveGroup & { groupExists?: boolean };
type PreviewParse = ParsedParseEntry & { existing: boolean };
type PreviewSpider = ParsedSpiderEntry & { existing: boolean };

interface SourceFormState {
  name: string;
  url: string;
  remark: string;
}

const EMPTY_SOURCE_FORM: SourceFormState = { name: "", url: "", remark: "" };

/* ---------------- 解析导入子页（票 22：替代弹窗，全宽展示四区块：站点、直播、解析器、spider jar） ---------------- */

function ImportView({
  initialUrl,
  initialSourceName,
  onBack,
  onSourcesChanged,
}: {
  initialUrl: string;
  initialSourceName?: string;
  onBack: () => void;
  onSourcesChanged: () => void;
}) {
  // 子页每次进入都是全新挂载，状态天然重置
  const [url, setUrl] = useState(initialUrl);
  // 外部数据源名称：导入时作为标签打到站点上；解析页内保存为外部数据源后也会回填
  const [sourceName, setSourceName] = useState(initialSourceName ?? "");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewEntry[] | null>(null);
  const [previewLives, setPreviewLives] = useState<PreviewLive[] | null>(null);
  const [previewBuiltin, setPreviewBuiltin] = useState<PreviewLiveGroup[] | null>(null);
  const [previewParses, setPreviewParses] = useState<PreviewParse[] | null>(null);
  const [previewSpiders, setPreviewSpiders] = useState<PreviewSpider[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [via, setVia] = useState<string | null>(null);
  /** 本次解析抓取的配置原文，供可折叠 JSON 区块展示 */
  const [configText, setConfigText] = useState<string | null>(null);
  const [openConfigJson, setOpenConfigJson] = useState(false);
  /** 每次重新解析后递增，用于重置共享解析块的勾选/筛选状态 */
  const [parseEpoch, setParseEpoch] = useState(0);
  const [importing, setImporting] = useState(false);
  /* 保存为外部数据源弹窗：地址行「保存」按钮触发 */
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveForm, setSaveForm] = useState<SourceFormState>(EMPTY_SOURCE_FORM);
  const [savingSource, setSavingSource] = useState(false);

  async function handleParse() {
    setParsing(true);
    setParseError(null);
    setPreview(null);
    setPreviewLives(null);
    setPreviewBuiltin(null);
    setPreviewParses(null);
    setPreviewSpiders(null);
    try {
      const res = await fetch("/api/sites/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        sites?: Array<ParsedSiteEntry & { existing: boolean }>;
        lives?: Array<ParsedLiveEntry & { sourceExists?: boolean }>;
        builtinLiveGroups?: PreviewLiveGroup[];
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
      setPreviewBuiltin(body.builtinLiveGroups ?? []);
      setPreviewParses(parseEntries);
      setPreviewSpiders(spiderEntries);
      setWarnings(body.warnings ?? []);
      setVia(body.via ?? null);
      setConfigText(body.text ?? null);
      setOpenConfigJson(false);
      setParseEpoch((n) => n + 1);
    } finally {
      setParsing(false);
    }
  }

  async function handleImportSelection(selection: ParsedSelection) {
    setImporting(true);
    try {
      const body = (await submitParsedImport(selection, {
        sites: preview ?? [],
        lives: previewLives ?? [],
        builtinLiveGroups: previewBuiltin ?? [],
        parses: previewParses ?? [],
        spiders: previewSpiders ?? [],
      })) as {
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
      const parts: string[] = [];
      if (body.imported) parts.push(`站点 ${body.imported}`);
      if (body.updated) parts.push(`更新站点 ${body.updated}`);
      if (body.livesImported) parts.push(`直播分组 ${body.livesImported}`);
      if (body.parsesImported) parts.push(`解析器 ${body.parsesImported}`);
      if (body.parsesUpdated) parts.push(`更新解析器 ${body.parsesUpdated}`);
      if (body.spidersImported) parts.push(`Spider jar ${body.spidersImported}`);
      if (body.spidersUpdated) parts.push(`更新 Spider jar ${body.spidersUpdated}`);
      notify.success(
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

  /** 保存为外部数据源（可选动作：不保存也可直接解析导入） */
  async function handleSaveSource(e: React.FormEvent) {
    e.preventDefault();
    if (!saveForm.name.trim() || !URL_PATTERN.test(saveForm.url.trim())) {
      notify.error("名称不能为空，地址必须是 http(s):// 开头的 URL");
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
          // 复用本次解析已抓到的原文，避免同一地址重复抓取
          text: configText ?? undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        notify.error(body.error ?? "保存失败");
        return;
      }
      notify.success("已保存为外部数据源");
      setSourceName(saveForm.name.trim());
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
        <ParsedBlocks
          key={parseEpoch}
          sites={preview ?? []}
          lives={previewLives ?? []}
          builtinLiveGroups={previewBuiltin ?? []}
          parses={previewParses ?? []}
          spiders={previewSpiders ?? []}
          warnings={warnings}
          onImport={(selection) => void handleImportSelection(selection)}
          importing={importing}
          rawText={configText}
        />
      </CardContent>

      {/* 保存为外部数据源弹窗 */}
      <Dialog
        open={saveOpen}
        onOpenChange={(open) => {
          setSaveOpen(open);
          if (!open) setSaveForm(EMPTY_SOURCE_FORM);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>保存为外部数据源</DialogTitle>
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

/** 解析子页的入口参数：地址 + 可选外部数据源名称（用于导入打标签） */
interface ImportViewState {
  url: string;
  sourceName?: string;
}

function ExternalConfigsPage({
  routeParam,
  onTitleChange,
}: {
  routeParam?: string;
  onTitleChange: (title: string | null) => void;
}) {
  const [items, setItems] = useState<ExternalConfig[]>([]);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExternalConfig | null>(null);
  const [form, setForm] = useState<SourceFormState>(EMPTY_SOURCE_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExternalConfig | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);

  /* 解析导入子页：非 null 时整页渲染导入视图；"" = 从地址解析（不保存直接用），有值 = 从记录解析 */
  const [importView, setImportView] = useState<ImportViewState | null>(null);

  // hash 路由：#/parse 进入「从地址解析」子页，其余回到列表
  useEffect(() => {
    if (routeParam === "parse") setImportView({ url: "" });
    else setImportView(null);
  }, [routeParam]);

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
      notify.error("名称不能为空，地址必须是 http(s):// 开头的 URL");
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
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        hasConfigJson?: boolean;
      };
      if (!res.ok) {
        notify.error(body.error ?? "保存失败");
        return;
      }
      notify.success(editing ? "外部数据源已更新" : "外部数据源已添加");
      if (!editing && body.hasConfigJson === false) {
        notify.warning("配置拉取失败，可稍后点「重新拉取」获取");
      }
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
      notify.error("删除失败");
      return;
    }
    notify.success("外部数据源已删除");
    await load();
  }

  /** 地址级检测：写回记录并刷新行 */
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
        notify.error(body.error ?? "检测失败");
        return;
      }
      if (body.ok) {
        notify.success(`${rec.name}：可达，解析出 ${body.siteCount ?? 0} 个站点`);
      } else {
        notify.warning(`${rec.name}：失败（${body.reason ?? "未知原因"}）`);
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
    const ok = rec.lastCheckStatus === "ok";
    const count = rec.lastCheckSiteCount == null ? "-" : `${rec.lastCheckSiteCount} 个站点`;
    const latency = rec.lastCheckLatencyMs == null ? "" : ` · ${rec.lastCheckLatencyMs}ms`;
    return (
      <div className="flex items-center gap-2">
        <Badge variant={ok ? "ok" : "danger"} className="w-fit">{ok ? "可达" : "失败"}</Badge>
        <span className="text-xs text-muted-foreground whitespace-nowrap">{count}{latency}</span>
      </div>
    );
  }

  /* 详情页（整页替换列表视图）：#/external/:id */
  if (routeParam && /^\d+$/.test(routeParam)) {
    return (
      <ExternalConfigDetail
        id={Number(routeParam)}
        onTitleChange={onTitleChange}
        onBack={() => {
          window.location.hash = "#/external";
        }}
      />
    );
  }

  /* 解析导入子页（整页替换列表视图） */
  if (importView !== null) {
    return (
      <ImportView
        initialUrl={importView.url}
        initialSourceName={importView.sourceName}
        onBack={() => {
          window.location.hash = "#/external";
        }}
        onSourcesChanged={() => void load()}
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>外部配置源</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => { window.location.hash = "#/parse"; }}>
            <Download />
            从地址解析
          </Button>
          <Button onClick={openCreate}>
            <Plus />
            新增外部数据源
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-xs text-subtle">
          外部数据源是保存起来的 TVBox 配置地址收藏夹：随时回来检测、解析、挑站点导入；不被配置方案引用。
        </p>
        {loading ? (
          <StateLoading />
        ) : items.length === 0 ? (
          <StateEmpty description="还没有外部数据源——点右上角「新增外部数据源」，或直接「从地址解析」用完即走" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>配置地址</TableHead>
                <TableHead>健康状况</TableHead>
                <TableHead>备注</TableHead>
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
                  <TableCell>{renderLastCheck(rec)}</TableCell>
                  <TableCell className="max-w-32 truncate text-muted-foreground">
                    {rec.remark ?? "-"}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="查看详情"
                        aria-label={`查看详情 ${rec.name}`}
                        onClick={() => {
                          window.location.hash = `#/external/${rec.id}`;
                        }}
                      >
                        <Eye />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="检测"
                        aria-label={`检测 ${rec.name}`}
                        disabled={checkingId === rec.id}
                        onClick={() => void handleCheck(rec)}
                      >
                        <Activity />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="编辑"
                        aria-label={`编辑 ${rec.name}`}
                        onClick={() => openEdit(rec)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="link-danger"
                        size="icon"
                        title="删除"
                        aria-label={`删除 ${rec.name}`}
                        onClick={() => setDeleteTarget(rec)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {items.length > 0 && <p className="mt-2 text-xs text-subtle">共 {items.length} 个外部数据源</p>}
      </CardContent>

      {/* 新增 / 编辑弹窗 */}
      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑外部数据源" : "新增外部数据源"}</DialogTitle>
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

      {/* 删除确认 */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该外部数据源？</AlertDialogTitle>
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


export default function ExternalConfigs(props: ComponentProps<typeof ExternalConfigsPage>) {
  return (
    <PageShell>
      <ExternalConfigsPage {...props} />
    </PageShell>
  );
}
