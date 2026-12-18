import { PageShell } from "@/components/layout/page-shell";
import { PageHeader, StateLoading } from "@/components/common";
import { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { notify } from "@/components/common";
import type {
  ExternalConfig,
  LiveGroup,
  Parse,
  PingResponse,
  ResourceSite,
} from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExternalLink } from "@/components/external-link";

interface SiteHealth {
  total: number;
  ok: number;
  failed: number;
  unknown: number;
  /** 最近一次检测时间（各站点 lastCheck.checkedAt 的最大值） */
  lastCheckedAt: string | null;
}

interface ContentScale {
  liveGroups: number;
  liveChannels: number;
  parses: number;
  externalConfigs: number;
}

interface ProfileStats {
  count: number;
  defaultUrl: string;
}

interface VersionStats {
  count: number;
  latestAt: string | null;
  latestSites: number | null;
}

interface Stats {
  sites: SiteHealth | null;
  content: ContentScale | null;
  profiles: ProfileStats | null;
  versions: VersionStats | null;
}

const EMPTY_STATS: Stats = { sites: null, content: null, profiles: null, versions: null };

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** 概览：服务端状态 + 四组统计（票 22） */
function OverviewPage() {
  const [ping, setPing] = useState<{ loading: boolean; data?: PingResponse; error?: string }>({
    loading: true,
  });
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrors([]);

    // 服务端状态与各组统计并发拉取；单个模块失败只影响自己
    setPing({ loading: true });
    const pingPromise = getJson<PingResponse>("/api/ping").then(
      (data) => setPing({ loading: false, data }),
      (err: unknown) =>
        setPing({ loading: false, error: err instanceof Error ? err.message : String(err) }),
    );

    const [resourceSitesR, livesR, parsesR, profilesR, versionsR, externalR] =
      await Promise.allSettled([
        getJson<{ items: ResourceSite[] }>("/api/resource-sites"),
        getJson<{ items: LiveGroup[] }>("/api/lives"),
        getJson<{ items: Parse[] }>("/api/parses"),
        getJson<{ items: Array<{ id: number; name: string; slug: string }> }>("/api/profiles"),
        getJson<{ items: Array<{ id: number; createdAt: string; siteCount: number }> }>(
          "/api/config-versions",
        ),
        getJson<{ items: ExternalConfig[] }>("/api/external-configs"),
      ]);

    const failed: string[] = [];
    function pick<T>(result: PromiseSettledResult<T>, label: string): T | null {
      if (result.status === "fulfilled") return result.value;
      failed.push(label);
      return null;
    }

    const resourceSites = pick(resourceSitesR, "站点");
    const lives = pick(livesR, "直播源");
    const parses = pick(parsesR, "解析器");
    const profiles = pick(profilesR, "配置方案");
    const versions = pick(versionsR, "配置版本");
    const externalConfigs = pick(externalR, "外部配置源");

    const siteHealth: SiteHealth | null = resourceSites
      ? (() => {
          let ok = 0;
          let failedCount = 0;
          let unknown = 0;
          let latest = 0;
          for (const s of resourceSites.items) {
            if (s.healthStatus === "ok") ok++;
            else if (s.healthStatus === "failed") failedCount++;
            else unknown++;
            const checked = s.lastCheck?.checkedAt;
            if (checked) latest = Math.max(latest, Date.parse(checked));
          }
          return {
            total: resourceSites.items.length,
            ok,
            failed: failedCount,
            unknown,
            lastCheckedAt: latest ? new Date(latest).toISOString() : null,
          };
        })()
      : null;

    const content: ContentScale | null =
      lives && parses && externalConfigs
        ? {
            liveGroups: lives.items.length,
            liveChannels: lives.items.reduce((sum, g) => sum + g.channels.length, 0),
            parses: parses.items.length,
            externalConfigs: externalConfigs.items.length,
          }
        : null;

    const profileStats: ProfileStats | null = profiles
      ? {
          count: profiles.items.length,
          defaultUrl: `${window.location.origin}/api/config/repo.json`,
        }
      : null;

    const versionStats: VersionStats | null = versions
      ? {
          count: versions.items.length,
          latestAt: versions.items[0]?.createdAt ?? null,
          latestSites: versions.items[0]?.siteCount ?? null,
        }
      : null;

    setStats({ sites: siteHealth, content, profiles: profileStats, versions: versionStats });
    setErrors(failed);
    setRefreshedAt(new Date());
    setLoading(false);
    await pingPromise;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="概览"
        description={
          refreshedAt
            ? `数据时间：${refreshedAt.toLocaleString("zh-CN")}`
            : "正在读取数据…"
        }
        actions={
          <Button variant="secondary" disabled={loading} onClick={() => void load()}>
            <RefreshCw />
            刷新
          </Button>
        }
      />
      {errors.length > 0 && (
        <p className="text-xs text-danger">部分数据读取失败：{errors.join("、")}</p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* 服务端状态：文案与结构与旧版保持一致，E2E 依赖「服务端状态」「正常」 */}
        <Card>
          <CardHeader>
            <CardTitle>服务端状态</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {ping.loading && <StateLoading />}
            {!ping.loading && ping.data && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  连接状态：<Badge variant="ok">正常</Badge>
                </div>
                <p className="text-muted-foreground">
                  服务端时间：{new Date(ping.data.serverTime).toLocaleString("zh-CN")}
                </p>
              </div>
            )}
            {!ping.loading && ping.error && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  连接状态：<Badge variant="danger">异常</Badge>
                </div>
                <p className="text-danger">{ping.error}</p>
                <p className="text-muted-foreground">
                  请确认服务端已启动（默认 http://localhost:3100）
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 站点健康 */}
        <Card>
          <CardHeader>
            <CardTitle>站点健康</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums">
                {stats.sites ? stats.sites.total : "—"}
              </span>
              <span className="text-xs text-muted-foreground">个站点</span>
            </div>
            {stats.sites && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="ok">可用 {stats.sites.ok}</Badge>
                <Badge variant="danger">失效 {stats.sites.failed}</Badge>
                <Badge variant="default">未测 {stats.sites.unknown}</Badge>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              最近检测：
              {stats.sites?.lastCheckedAt
                ? new Date(stats.sites.lastCheckedAt).toLocaleString("zh-CN")
                : "从未测过"}
            </p>
          </CardContent>
        </Card>

        {/* 内容规模 */}
        <Card>
          <CardHeader>
            <CardTitle>内容规模</CardTitle>
          </CardHeader>
          <CardContent>
            {stats.content ? (
              <dl className="flex flex-col gap-1.5 text-sm">
                <StatRow label="直播分组" value={stats.content.liveGroups} />
                <StatRow label="直播频道" value={stats.content.liveChannels} />
                <StatRow label="解析器" value={stats.content.parses} />
                <StatRow label="外部配置源" value={stats.content.externalConfigs} />
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">—</p>
            )}
          </CardContent>
        </Card>

        {/* 方案 */}
        <Card>
          <CardHeader>
            <CardTitle>方案</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums">
                {stats.profiles ? stats.profiles.count : "—"}
              </span>
              <span className="text-xs text-muted-foreground">个方案</span>
            </div>
            {stats.profiles && (
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-base bg-muted px-2 py-1 font-mono text-xs">
                  <ExternalLink href={stats.profiles.defaultUrl} />
                </code>
                <Button
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    void navigator.clipboard.writeText(stats.profiles!.defaultUrl);
                    notify.success("默认方案地址已复制");
                  }}
                >
                  <Copy />
                  复制
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 版本 */}
        <Card>
          <CardHeader>
            <CardTitle>版本</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums">
                {stats.versions ? stats.versions.count : "—"}
              </span>
              <span className="text-xs text-muted-foreground">个快照（上限 10）</span>
            </div>
            {stats.versions && (
              <p className="text-xs text-muted-foreground">
                最近快照：
                {stats.versions.latestAt
                  ? `${new Date(stats.versions.latestAt).toLocaleString("zh-CN")}（${stats.versions.latestSites ?? 0} 个站点）`
                  : "还没有快照"}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}


export default function Overview() {
  return (
    <PageShell>
      <OverviewPage />
    </PageShell>
  );
}
