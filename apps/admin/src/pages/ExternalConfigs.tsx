import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CircleAlert, Download, Info, Plus, RefreshCw, Trash2, TriangleAlert, Zap } from "lucide-react";
import type {
  BatchSiteCheckResultItem,
  ExternalConfig,
  ParsedSiteEntry,
  SiteType,
} from "@tvbox-hub/shared";
import { SITE_TYPES, SITE_TYPE_LABELS } from "@tvbox-hub/shared";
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Spinner } from "@/components/ui/spinner";

const TYPE_OPTIONS = SITE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${SITE_TYPE_LABELS[t]}`,
}));

const URL_PATTERN = /^https?:\/\/.+/i;

type PreviewEntry = ParsedSiteEntry & { existing: boolean };

interface SourceFormState {
  name: string;
  url: string;
  remark: string;
}

const EMPTY_SOURCE_FORM: SourceFormState = { name: "", url: "", remark: "" };

/* ---------------- 解析导入对话框 ---------------- */

function ImportDialog({
  open,
  initialUrl,
  onClose,
  onSourcesChanged,
}: {
  open: boolean;
  initialUrl: string;
  onClose: () => void;
  onSourcesChanged: () => void;
}) {
  const [url, setUrl] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewEntry[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [via, setVia] = useState<string | null>(null);
  /** 选中集合按预览列表下标记录（编辑后仍保持勾选关系） */
  const [selected, setSelected] = useState<Set<number>>(new Set());
  /** 站点级测活结果：下标 → 结果（临时展示，不落库） */
  const [checks, setChecks] = useState<Record<number, BatchSiteCheckResultItem>>({});
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingOne, setCheckingOne] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [importing, setImporting] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [savingSource, setSavingSource] = useState(false);

  /* 每次打开重置，带入初始地址 */
  useEffect(() => {
    if (open) {
      setUrl(initialUrl);
      setParseError(null);
      setPreview(null);
      setWarnings([]);
      setVia(null);
      setSelected(new Set());
      setChecks({});
      setSearch("");
      setSaveName("");
    }
  }, [open, initialUrl]);

  function patchEntry(index: number, patch: Partial<ParsedSiteEntry>) {
    setPreview((prev) =>
      prev ? prev.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)) : prev,
    );
  }

  function toggle(index: number, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  const visibleIndexes = (preview ?? []).map((_, i) => i).filter((i) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const entry = preview![i]!;
    return entry.name.toLowerCase().includes(q) || entry.api.toLowerCase().includes(q);
  });

  /** 站点级批量测活：给定的预览下标集合（不落库，仅对话框内展示） */
  async function runChecks(indexes: number[], single?: number) {
    if (!preview || indexes.length === 0) return;
    if (single !== undefined) setCheckingOne(single);
    else setCheckingAll(true);
    try {
      const res = await fetch("/api/site-checks/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checks: indexes.map((i) => ({ type: preview[i]!.type, api: preview[i]!.api })) }),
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
    setParseError(null);
    setPreview(null);
    setSelected(new Set());
    setChecks({});
    try {
      const res = await fetch("/api/sites/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        sites?: Array<ParsedSiteEntry & { existing: boolean }>;
        warnings?: string[];
        via?: string;
        error?: string;
      };
      if (!res.ok) {
        setParseError(body.error ?? `解析失败（HTTP ${res.status}）`);
        return;
      }
      setPreview(body.sites ?? []);
      setWarnings(body.warnings ?? []);
      setVia(body.via ?? null);
      // 默认勾选非重复条目；已存在的默认不勾（勾选即覆盖更新）
      setSelected(
        new Set((body.sites ?? []).map((s, i) => (s.existing ? -1 : i)).filter((i) => i >= 0)),
      );
    } finally {
      setParsing(false);
    }
  }

  async function handleImport() {
    const picked = [...selected];
    if (picked.length === 0) {
      toast.warning("请至少选择一个要导入的站点");
      return;
    }
    setImporting(true);
    try {
      const res = await fetch("/api/sites/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // 已存在且被勾选 = 覆盖更新（更新名称/类型，分组与测活历史保留）
          sites: picked.map((i) => ({ ...preview![i]!, overwrite: preview![i]!.existing })),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        imported?: number;
        updated?: number;
        skipped?: string[];
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error ?? "导入失败");
        return;
      }
      toast.success(
        `已导入 ${body.imported ?? 0} 个站点` +
          (body.updated ? `、更新 ${body.updated} 个已有站点` : "") +
          (body.skipped?.length ? `；跳过 ${body.skipped.length} 个重复/无效条目` : ""),
      );
      onClose();
    } finally {
      setImporting(false);
    }
  }

  /** 保存为外部源（可选动作：不保存也可直接解析导入） */
  async function handleSaveSource() {
    if (!saveName.trim()) {
      toast.error("请填写外部源名称");
      return;
    }
    if (!URL_PATTERN.test(url.trim())) {
      toast.error("配置地址必须是 http(s):// 开头的 URL");
      return;
    }
    setSavingSource(true);
    try {
      const res = await fetch("/api/external-configs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: saveName.trim(), url: url.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? "保存失败");
        return;
      }
      toast.success("已保存为外部源");
      setSaveName("");
      onSourcesChanged();
    } finally {
      setSavingSource(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[min(94vw,46rem)]">
        <DialogHeader>
          <DialogTitle>从配置导入站点</DialogTitle>
        </DialogHeader>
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
            <div>
              <AlertTitle>部分条目已跳过</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-4">
                  {warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </AlertDescription>
            </div>
          </Alert>
        )}
        {preview && preview.length === 0 && (
          <Alert variant="info">
            <Info />
            <AlertDescription>配置中没有可导入的站点</AlertDescription>
          </Alert>
        )}
        {preview && preview.length > 0 && (
          <>
            {/* 工具行：搜索过滤 + 全选/反选 + 批量测活 */}
            <div className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="按名称或地址过滤"
                className="w-56"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSelected(new Set(visibleIndexes))}
              >
                全选
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setSelected((prev) => {
                    const next = new Set<number>();
                    for (const i of visibleIndexes) if (!prev.has(i)) next.add(i);
                    return next;
                  })
                }
              >
                反选
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={checkingAll}
                onClick={() => void runChecks(preview.map((_, i) => i))}
              >
                <Zap />
                全部测活
              </Button>
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                已选 {selected.size}/{preview.length}
              </span>
            </div>
            <div className="max-h-80 overflow-y-auto">
              <div className="flex flex-col gap-2">
                {visibleIndexes.map((index) => {
                  const entry = preview[index]!;
                  const check = checks[index];
                  return (
                    <div key={index} className="rounded-base border border-border p-2.5">
                      <div className="flex flex-wrap gap-2">
                        <Checkbox
                          checked={selected.has(index)}
                          onCheckedChange={(checked) => toggle(index, checked === true)}
                          aria-label={`选择 ${entry.name}`}
                        />
                        <Input
                          value={entry.name}
                          onChange={(e) => patchEntry(index, { name: e.target.value })}
                          placeholder="站点名称"
                          className="w-44 flex-1"
                          maxLength={100}
                        />
                        <Select
                          value={String(entry.type)}
                          onValueChange={(t) => patchEntry(index, { type: Number(t) as SiteType })}
                        >
                          <SelectTrigger className="w-40" aria-label="导入类型">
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
                        <Button
                          variant="link"
                          size="sm"
                          className="shrink-0"
                          disabled={checkingOne === index}
                          onClick={() => void runChecks([index], index)}
                        >
                          测活
                        </Button>
                      </div>
                      <Input
                        value={entry.api}
                        onChange={(e) => patchEntry(index, { api: e.target.value })}
                        placeholder="接口地址"
                        className="mt-2 font-mono text-xs"
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {entry.existing && (
                          <Badge variant="warning">已存在 · 勾选后将覆盖更新名称与类型</Badge>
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
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
        <DialogFooter className="flex-col items-stretch gap-3 sm:flex-col sm:items-stretch">
          {/* 保存为外部源：可选动作 */}
          <div className="flex items-center gap-2 border-t border-border pt-3">
            <Label htmlFor="import-save-name" className="shrink-0 text-xs text-muted-foreground">
              保存为外部源
            </Label>
            <Input
              id="import-save-name"
              placeholder="名称（选填，保存后可随时回来重新解析）"
              className="flex-1"
              maxLength={50}
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
            />
            <Button
              variant="secondary"
              className="shrink-0"
              disabled={savingSource || !saveName.trim() || !url.trim()}
              onClick={() => void handleSaveSource()}
            >
              保存
            </Button>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              取消
            </Button>
            <Button disabled={importing || selected.size === 0} onClick={() => void handleImport()}>
              导入所选（{selected.size}）
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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

  /* 解析导入对话框：initialUrl 有值 = 从记录导入；null = 从地址导入（不保存直接用） */
  const [importOpen, setImportOpen] = useState(false);
  const [importUrl, setImportUrl] = useState<string | null>(null);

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

  return (
    <Card>
      <CardHeader>
        <CardTitle>外部配置源</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setImportUrl(null);
              setImportOpen(true);
            }}
          >
            <Download />
            从地址导入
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
            还没有外部源——点右上角「新增外部源」，或直接「从地址导入」用完即走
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
                    {rec.url}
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
                        disabled={checkingId === rec.id}
                        onClick={() => void handleCheck(rec)}
                      >
                        <RefreshCw />
                        测活
                      </Button>
                      <Button
                        variant="link"
                        size="sm"
                        onClick={() => {
                          setImportUrl(rec.url);
                          setImportOpen(true);
                        }}
                      >
                        导入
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

      {/* 解析导入对话框：initialUrl null = 从地址导入 */}
      <ImportDialog
        open={importOpen}
        initialUrl={importUrl ?? ""}
        onClose={() => setImportOpen(false)}
        onSourcesChanged={() => void load()}
      />
    </Card>
  );
}
