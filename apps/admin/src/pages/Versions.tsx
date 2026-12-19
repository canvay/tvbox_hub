import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState } from "react";
import { Eye, History, RotateCcw } from "lucide-react";
import type { TvboxRepoConfig } from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  PageHeader,
  StateEmpty,
  ConfirmDialog,
  notify,
} from "@/components/common";
import {
  DataTableColumnHeader,
  DataTableRowActions,
  DataTableToolbar,
  DataTableView,
  useDataTable,
} from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";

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

  const columns: ColumnDef<VersionMeta>[] = [
    {
      accessorKey: "id",
      header: ({ column }) => <DataTableColumnHeader column={column} title="版本" />,
      cell: ({ row }) => <span className="font-medium">#{row.original.id}</span>,
      meta: { label: "版本" },
    },
    {
      accessorKey: "createdAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title="创建时间" />,
      cell: ({ row }) => (
        <span className="text-muted-foreground">{new Date(row.original.createdAt).toLocaleString("zh-CN")}</span>
      ),
      meta: { label: "创建时间" },
    },
    {
      accessorKey: "siteCount",
      header: ({ column }) => <DataTableColumnHeader column={column} title="站点数" />,
      cell: ({ row }) => <Badge variant="default">{row.original.siteCount}</Badge>,
      meta: { label: "站点数" },
    },
    {
      id: "actions",
      header: "操作",
      cell: ({ row }) => (
        <DataTableRowActions
          label={`操作版本 ${row.original.id}`}
          actions={[
            { label: "查看", icon: Eye, onSelect: () => void openDetail(row.original.id) },
            {
              label: "回滚",
              icon: RotateCcw,
              onSelect: () => setRollbackTarget(row.original),
            },
          ]}
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table } = useDataTable({ data: items, columns, getRowId: (record) => String(record.id) });

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader
        title="接口版本"
        description="生成版本保存当前接口方案的站点快照（最多 10 个）；回滚前自动存档、可撤销。配置实时生效，版本仅用于存档恢复。"
        actions={
          <Button disabled={generating} onClick={() => void handleGenerate()}>
            <History />
            生成版本
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <DataTableView
          table={table}
          loading={loading}
          toolbar={<DataTableToolbar table={table} />}
          empty={<StateEmpty title="还没有版本" description="点右上角「生成版本」保存当前配置" />}
        />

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
              <CodeBlock data-testid="version-json">
                <CodeBlockContent className="max-h-96">
                  {JSON.stringify(detail.config, null, 2)}
                </CodeBlockContent>
              </CodeBlock>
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
      </div>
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
