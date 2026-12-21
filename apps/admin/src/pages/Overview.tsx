import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Database, Film, Radio, RefreshCw, Tv, type LucideIcon } from "lucide-react";
import {
  SITE_TYPES,
  SITE_TYPE_LABELS,
  type ExternalConfig,
  type ExternalLiveSource,
  type LiveGroup,
  type PingResponse,
  type ResourceSite,
  type Site,
} from "@tvbox-hub/shared";
import { PageHeader, ServerStatusBadge, StateLoading } from "@/components/common";
import { PageShell } from "@/components/layout/page-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface ChartDatum {
  name: string;
  value: number;
}

interface Stats {
  /** 影视站点数（真实资源站实体） */
  sites: number | null;
  /** 直播频道数（各分组频道之和） */
  channels: number | null;
  /** 外部数据源数（外部影视配置源） */
  externalConfigs: number | null;
  /** 外部直播源数（外部直播订阅） */
  externalLiveSources: number | null;
  /** 影视接口各类型数 */
  siteTypes: ChartDatum[];
  /** 各频道分组频道数 */
  liveGroups: ChartDatum[];
}

const EMPTY_STATS: Stats = {
  sites: null,
  channels: null,
  externalConfigs: null,
  externalLiveSources: null,
  siteTypes: [],
  liveGroups: [],
};

/** 图表统一尺寸与样式：集中管理，避免在 JSX 中散落魔法数 */
const CHART_HEIGHT = 280;
const CHART_FONT_SIZE = 12;
const CHART_Y_AXIS_WIDTH = 32;
const CHART_BAR_RADIUS = 4;
const CHART_TOOLTIP_RADIUS = 8;
const CHART_MARGIN = { top: 8, right: 8, bottom: 8, left: 0 } as const;
/** 坐标轴刻度的语义色：明暗主题跟随 --muted-foreground */
const CHART_AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: CHART_FONT_SIZE } as const;
const CHART_TOOLTIP_STYLE = {
  background: "var(--background)",
  border: "1px solid var(--border)",
  borderRadius: CHART_TOOLTIP_RADIUS,
  fontSize: CHART_FONT_SIZE,
} as const;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** 概览：服务端状态 + 四项数量统计 + 两张分布图 */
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

    setPing({ loading: true });
    const pingPromise = getJson<PingResponse>("/api/ping").then(
      (data) => setPing({ loading: false, data }),
      (err: unknown) =>
        setPing({ loading: false, error: err instanceof Error ? err.message : String(err) }),
    );

    // 各统计并发拉取，单个模块失败只影响自己
    const [resourceSitesR, livesR, sitesR, externalConfigsR, externalLivesR] =
      await Promise.allSettled([
        getJson<{ items: ResourceSite[] }>("/api/resource-sites"),
        getJson<{ items: LiveGroup[] }>("/api/lives"),
        getJson<{ items: Site[] }>("/api/sites"),
        getJson<{ items: ExternalConfig[] }>("/api/external-configs"),
        getJson<{ items: ExternalLiveSource[] }>("/api/external-live-sources"),
      ]);

    const failed: string[] = [];
    function pick<T>(result: PromiseSettledResult<T>, label: string): T | null {
      if (result.status === "fulfilled") return result.value;
      failed.push(label);
      return null;
    }

    const resourceSites = pick(resourceSitesR, "影视站点");
    const lives = pick(livesR, "直播频道");
    const interfaces = pick(sitesR, "影视接口");
    const externalConfigs = pick(externalConfigsR, "外部数据源");
    const externalLives = pick(externalLivesR, "外部直播源");

    const siteTypeCounts = new Map(interfaces?.items.map((s) => [s.type, 0]));
    for (const item of interfaces?.items ?? []) {
      siteTypeCounts.set(item.type, (siteTypeCounts.get(item.type) ?? 0) + 1);
    }

    setStats({
      sites: resourceSites?.items.length ?? null,
      channels: lives?.items.reduce((sum, group) => sum + group.channels.length, 0) ?? null,
      externalConfigs: externalConfigs?.items.length ?? null,
      externalLiveSources: externalLives?.items.length ?? null,
      siteTypes: SITE_TYPES.map((type) => ({
        name: SITE_TYPE_LABELS[type],
        value: siteTypeCounts.get(type) ?? 0,
      })),
      liveGroups:
        lives?.items.map((group) => ({
          name: group.name,
          value: group.channels.length,
        })) ?? [],
    });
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
          refreshedAt ? `数据时间：${refreshedAt.toLocaleString("zh-CN")}` : "正在读取数据…"
        }
        actions={
          <Button variant="secondary" disabled={loading} onClick={() => void load()}>
            <RefreshCw />
            刷新
          </Button>
        }
      />

      {/* 服务端状态：登录流程依赖此文案与「正常」徽标 */}
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">服务端状态：</span>
        {ping.loading && <StateLoading />}
        {!ping.loading && ping.data && (
          <>
            <ServerStatusBadge ok />
            <span className="text-xs text-muted-foreground">
              服务端时间：{new Date(ping.data.serverTime).toLocaleString("zh-CN")}
            </span>
          </>
        )}
        {!ping.loading && ping.error && (
          <>
            <ServerStatusBadge ok={false} />
            <span className="text-xs text-danger">{ping.error}</span>
          </>
        )}
      </div>

      {errors.length > 0 && (
        <p className="text-xs text-danger">部分数据读取失败：{errors.join("、")}</p>
      )}

      {/* 四项数量统计 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="影视站点数量"
          value={stats.sites}
          description="已收录的影视资源站点"
          icon={Film}
        />
        <StatCard
          title="直播频道数量"
          value={stats.channels}
          description="各分组下的直播频道总数"
          icon={Tv}
        />
        <StatCard
          title="外部数据源数量"
          value={stats.externalConfigs}
          description="外部影视配置源"
          icon={Database}
        />
        <StatCard
          title="外部直播源数量"
          value={stats.externalLiveSources}
          description="外部直播订阅源"
          icon={Radio}
        />
      </div>

      {/* 两张分布图 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="影视接口各类型数"
          description="按接口接入类型统计"
          data={stats.siteTypes}
          emptyText="暂无影视接口数据"
        />
        <ChartCard
          title="各频道分组频道数"
          description="按频道分组统计频道数量"
          data={stats.liveGroups}
          emptyText="暂无直播频道数据"
        />
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  description,
  icon: Icon,
}: {
  title: string;
  value: number | null;
  description: string;
  icon: LucideIcon;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold tabular-nums">{value ?? "—"}</div>
        <p className="text-xs text-muted-foreground">{description}</p>
      </CardContent>
    </Card>
  );
}

function ChartCard({
  title,
  description,
  data,
  emptyText,
}: {
  title: string;
  description: string;
  data: ChartDatum[];
  emptyText: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="ps-2">
        {data.length === 0 ? (
          <div
            className="flex items-center justify-center text-sm text-muted-foreground"
            style={{ height: CHART_HEIGHT }}
          >
            {emptyText}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
            <BarChart data={data} margin={CHART_MARGIN}>
              <XAxis
                dataKey="name"
                stroke="var(--muted-foreground)"
                tick={CHART_AXIS_TICK}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                stroke="var(--muted-foreground)"
                tick={CHART_AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={CHART_Y_AXIS_WIDTH}
                allowDecimals={false}
              />
              <Tooltip cursor={{ fill: "var(--muted)" }} contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar
                dataKey="value"
                fill="currentColor"
                radius={[CHART_BAR_RADIUS, CHART_BAR_RADIUS, 0, 0]}
                className="fill-chart-1"
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export default function Overview() {
  return (
    <PageShell>
      <OverviewPage />
    </PageShell>
  );
}
