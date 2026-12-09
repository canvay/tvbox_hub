import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Info, History } from "lucide-react";
import type { TvboxRepoConfig } from "@tvbox-hub/shared";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Spinner } from "@/components/ui/spinner";

interface VersionMeta {
  id: number;
  createdAt: string;
  siteCount: number;
}

interface VersionDetail extends VersionMeta {
  config: TvboxRepoConfig;
}

/** 配置版本历史与回滚（动态服务模式：回滚恢复快照时刻的默认方案成员集合） */
export default function Versions() {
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
      toast.error(err instanceof Error ? err.message : "加载版本列表失败");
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
        toast.error(body.error ?? "生成版本失败");
        return;
      }
      toast.success(`已生成版本（${body.siteCount} 个站点）`);
      await load();
    } finally {
      setGenerating(false);
    }
  }

  async function openDetail(id: number) {
    const res = await fetch(`/api/config-versions/${id}`);
    if (!res.ok) {
      toast.error("版本内容加载失败");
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
      toast.error(body.error ?? "回滚失败");
      return;
    }
    toast.success(
      `已回滚：加入 ${body.enabled} 个、移出 ${body.disabled} 个` +
        (body.missingIds?.length ? `；${body.missingIds.length} 个站点已被删除无法恢复` : ""),
    );
    await load();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>配置版本</CardTitle>
        <Button disabled={generating} onClick={() => void handleGenerate()}>
          <History />
          生成版本
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Alert variant="info">
          <Info />
          <AlertDescription>
            「生成版本」把当前默认方案的成员站点集合存为快照（只保留最近 10 个，最旧的自动删除）；「回滚」恢复到快照时刻的成员集合（回滚前会自动保存当前状态，可撤销回滚）。配置本身实时生效，版本仅作存档与恢复。
          </AlertDescription>
        </Alert>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            还没有版本——点右上角「生成版本」保存当前配置
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>版本</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead>站点数</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((record) => (
                <TableRow key={record.id}>
                  <TableCell className="font-medium">#{record.id}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(record.createdAt).toLocaleString("zh-CN")}
                  </TableCell>
                  <TableCell>
                    <Badge variant="default">{record.siteCount}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      <Button variant="link" size="sm" onClick={() => void openDetail(record.id)}>
                        查看
                      </Button>
                      <Button variant="link" size="sm" onClick={() => setRollbackTarget(record)}>
                        回滚
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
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
      <AlertDialog open={rollbackTarget !== null} onOpenChange={(open) => !open && setRollbackTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>回滚到该版本的成员集合？</AlertDialogTitle>
            <AlertDialogDescription>当前状态会先自动保存为新版本，可撤销回滚。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleRollback(rollbackTarget!.id)}>
              确定
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
