import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";
import {
  EXTERNAL_LIVE_CATEGORY_LABELS,
  type ExternalLiveSource,
  type ExternalLiveSourceCheckResult,
  type LiveGroup,
  type ParsedLiveGroup,
} from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ExternalLink } from "@/components/external-link";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

interface ParsedResult {
  groups: ParsedLiveGroup[];
  warnings: string[];
  via: string | null;
  fetchedAt: string | null;
}

/** 外部直播源详情：只读快照 + 显式抓取 + 解析预览 + 勾选导入 */
export default function ExternalLiveSourceDetail({
  id,
  onTitleChange,
}: {
  id: string;
  onTitleChange: (title: string | null) => void;
}) {
  const [source, setSource] = useState<ExternalLiveSource | null>(null);
  const [groups, setGroups] = useState<LiveGroup[]>([]);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<ExternalLiveSourceCheckResult | null>(null);

  const load = useCallback(async () => {
    try {
      const [sourceRes, groupRes, rawRes] = await Promise.all([
        fetch("/api/external-live-sources"),
        fetch("/api/lives"),
        fetch(`/api/external-live-sources/${id}/raw`),
      ]);
      if (!sourceRes.ok) throw new Error("外部直播源不存在");
      const list = ((await sourceRes.json()) as { items: ExternalLiveSource[] }).items;
      const found = list.find((s) => String(s.id) === id) ?? null;
      setSource(found);
      onTitleChange(found?.name ?? null);
      if (groupRes.ok) setGroups(((await groupRes.json()) as { items: LiveGroup[] }).items);
      if (rawRes.ok) setSnapshot(((await rawRes.json()) as { text: string | null }).text);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载失败");
    }
  }, [id, onTitleChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const doRefresh = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/external-live-sources/${id}/raw`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok) return toast.error(body.error ?? "抓取失败");
      setSnapshot(body.text ?? null);
      setParsed(null);
      toast.success("快照已更新，点「解析频道」查看内容");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const doParse = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/external-live-sources/${id}/parsed`);
      const body = (await res.json().catch(() => ({}))) as ParsedResult & { error?: string };
      if (!res.ok) return toast.error(body.error ?? "解析失败");
      setParsed(body);
      setSelected(new Set());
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
      if (!res.ok) return toast.error(body.error ?? "检测失败");
      setCheckResult(body);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "检测失败");
    } finally {
      setChecking(false);
    }
  };

  const keyOf = (gi: number, ci: number) => `${gi}:${ci}`;

  const toggle = (key: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const doImport = async () => {
    if (!parsed) return;
    const chosen = parsed.groups.flatMap((g, gi) => {
      const channels = g.channels.filter((_, ci) => selected.has(keyOf(gi, ci)));
      return channels.length ? [{ ...g, channels }] : [];
    });
    if (chosen.length === 0) return toast.error("请至少勾选一个频道");
    const targetGroup = groups.find((g) => String(g.id) === target);
    setBusy(true);
    try {
      const res = await fetch(`/api/external-live-sources/${id}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groups: chosen.map((g) => {
            if (target === "__new__") return { ...g, name: newGroupName.trim() || g.name };
            if (targetGroup) {
              return {
                ...g,
                name: targetGroup.name,
                ...(targetGroup.password ? { password: targetGroup.password } : {}),
              };
            }
            return g;
          }),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        groupsCreated?: number;
        channelsCreated?: number;
        urlsMerged?: number;
        error?: string;
      };
      if (!res.ok) return toast.error(body.error ?? "导入失败");
      toast.success(
        `导入完成：新建 ${body.groupsCreated} 组、${body.channelsCreated} 频道，合并 ${body.urlsMerged} 路`,
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => { window.location.hash = "#/externalLiveSources"; }}>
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
          <Button onClick={() => void doParse()} disabled={busy || !snapshot}>
            <Download />
            解析频道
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

        {snapshot && (
          <details className="rounded-base border border-border">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium">快照原文</summary>
            <Textarea readOnly value={snapshot} rows={12} className="font-mono text-xs" />
          </details>
        )}

        {busy && <Spinner />}

        {parsed && (
          <div className="flex flex-col gap-3">
            {parsed.warnings.length > 0 && (
              <Alert variant="warning">
                <AlertDescription>{parsed.warnings.join("；")}</AlertDescription>
              </Alert>
            )}
            {parsed.groups.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">未解析出任何频道</p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-3 rounded-base border border-border px-3 py-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs text-muted-foreground" htmlFor="target-group">
                      导入目标频道组
                    </label>
                    <Select value={target} onValueChange={setTarget}>
                      <SelectTrigger id="target-group" className="w-56">
                        <SelectValue placeholder="每组按原名导入" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__each__">每组按原名导入</SelectItem>
                        <SelectItem value="__new__">全部导入到新建组</SelectItem>
                        {groups.map((g) => (
                          <SelectItem key={g.id} value={String(g.id)}>
                            {g.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {target === "__new__" && (
                    <div className="flex flex-col gap-1">
                      <label className="text-xs text-muted-foreground" htmlFor="new-group">
                        新组名称
                      </label>
                      <input
                        id="new-group"
                        className="rounded-base border border-border bg-surface px-2 py-1.5 text-sm"
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                      />
                    </div>
                  )}
                  <Button onClick={() => void doImport()} disabled={busy || selected.size === 0}>
                    导入勾选频道（{selected.size}）
                  </Button>
                </div>
                {parsed.groups.map((g, gi) => (
                  <div key={gi} className="rounded-base border border-border">
                    <div className="border-b border-border px-3 py-2 text-sm font-medium">
                      {g.name}
                      {g.password && <span className="ml-2 text-xs text-muted-foreground">密码：{g.password}</span>}
                    </div>
                    <ul className="divide-y divide-border">
                      {g.channels.map((ch, ci) => {
                        const key = keyOf(gi, ci);
                        return (
                          <li key={ci} className="flex items-center gap-3 px-3 py-2">
                            <Checkbox
                              checked={selected.has(key)}
                              onCheckedChange={(v) => toggle(key, v === true)}
                              aria-label={`选择频道 ${ch.name}`}
                            />
                            <div className="min-w-0">
                              <div className="text-sm">{ch.name}</div>
                              <div className="truncate font-mono text-xs text-muted-foreground">
                                {ch.urls.map((u) => (u.name ? `${u.url}$${u.name}` : u.url)).join("  |  ")}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
