import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState } from "react";
import { Info, History } from "lucide-react";
import type { TvboxRepoConfig } from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  PageHeader,
  DataTable,
  type DataTableColumn,
  StateEmpty,
  ConfirmDialog,
  notify,
} from "@/components/common";

interface VersionMeta {
  id: number;
  createdAt: string;
  siteCount: number;
}

interface VersionDetail extends VersionMeta {
  config: TvboxRepoConfig;
}

/** 配置版本历史与回滚（动态服务模式：回滚恢复快照时刻的默认方案成员集合） */
function VersionsPage() {
  const [items, setItems] = useState<VersionMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [rollbackTarget, setRollbackTarget] = useState<VersionMeta | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/config-versions");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: VersionMeta[] };
      setItems(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载版本列表失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await fetch("/api/config-versions/generate", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { siteCount?: number; error?: string };
      if (!res.ok) {
        notify.error(body.error ?? "生成版本失败");
        return;
      }
      notify.success(`已生成版本（${body.siteCount} 个站点）`);
      await load();
    } finally {
      setGenerating(false);
    }
  }

  async function openDetail(id: number) {
    const res = await fetch(`/api/config-versions/${id}`);
    if (!res.ok) {
      notify.error("版本内容加载失败");
      return;
    }
    setDetail((await res.json()) as VersionDetail);
  }

  async function handleRollback(id: number) {
    const res = await fetch(`/api/config-versions/${id}/rollback`, { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as {
      enabled?: number;
      disabled?: number;
      missingIds?: number[];
      error?: string;
    };
    if (!res.ok) {
      notify.error(body.error ?? "回滚失败");
      return;
    }
    notify.success(
      `已回滚：加入 ${body.enabled} 个、移出 ${body.disabled} 个` +
        (body.missingIds?.length ? `；${body.missingIds.length} 个站点已被删除无法恢复` : ""),
    );
    await load();
  }

  const columns: DataTableColumn<VersionMeta>[] = [
    { key: "id", header: "版本", cell: (record) => <span className="font-medium">#{record.id}</span> },
    {
      key: "createdAt",
      header: "创建时间",
      cell: (record) => (
        <span className="text-muted-foreground">{new Date(record.createdAt).toLocaleString("zh-CN")}</span>
      ),
    },
    { key: "siteCount", header: "站点数", cell: (record) => <Badge variant="default">{record.siteCount}</Badge> },
    {
      key: "actions",
      header: "操作",
      cell: (record) => (
        <div className="flex gap-0.5">
          <Button variant="link" size="sm" onClick={() => void openDetail(record.id)}>
            查看
          </Button>
          <Button variant="link" size="sm" onClick={() => setRollbackTarget(record)}>
            回滚
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="版本"
        actions={
          <Button disabled={generating} onClick={() => void handleGenerate()}>
            <History />
            生成版本
          </Button>
        }
      />
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="info">
          <Info />
          <AlertDescription>
            「生成版本」把当前默认方案的成员站点集合存为快照（只保留最近 10 个，最旧的自动删除）；「回滚」恢复到快照时刻的成员集合（回滚前会自动保存当前状态，可撤销回滚）。配置本身实时生效，版本仅作存档与恢复。
          </AlertDescription>
        </Alert>
        <DataTable
          columns={columns}
          rows={items}
          rowKey={(record) => record.id}
          loading={loading}
          empty={<StateEmpty title="还没有版本" description="点右上角「生成版本」保存当前配置" />}
        />
      </CardContent>

      {/* 版本内容 */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="w-[min(92vw,40rem)]">
          <DialogHeader>
            <DialogTitle>{detail ? `版本 #${detail.id} 的配置内容` : ""}</DialogTitle>
          </DialogHeader>
          {detail && (
            <>
              <p className="text-sm text-muted-foreground">
                {new Date(detail.createdAt).toLocaleString("zh-CN")} · {detail.siteCount} 个站点
              </p>
              <pre
                data-testid="version-json"
                className="max-h-96 overflow-auto rounded-base bg-muted p-4 font-mono text-xs leading-relaxed"
              >
                {JSON.stringify(detail.config, null, 2)}
              </pre>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* 回滚确认 */}
      <ConfirmDialog
        open={rollbackTarget !== null}
        onOpenChange={(open) => !open && setRollbackTarget(null)}
        title="回滚到该版本的成员集合？"
        description="当前状态会先自动保存为新版本，可撤销回滚。"
        onConfirm={() => {
          if (rollbackTarget) void handleRollback(rollbackTarget.id);
        }}
      />
      </Card>
    </div>
  );
}


export default function Versions() {
  return (
    <PageShell>
      <VersionsPage />
    </PageShell>
  );
}
