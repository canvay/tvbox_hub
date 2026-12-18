import { useEffect, useState } from "react";
import { notify } from "@/components/common";
import type { ResourceSiteDetail } from "@tvbox-hub/shared";
import { SITE_TYPE_LABELS } from "@tvbox-hub/shared";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { SiteIcon } from "@/components/site-icon";
import { ExternalLink } from "@/components/external-link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/**
 * 站点详情弹窗：展示站点属性与其下挂载的接口列表。
 * 资源站点列表的「接口」按钮、站点接口页的「所属站点」列共用。
 */
export function ResourceSiteDetailDialog({
  siteId,
  onClose,
}: {
  siteId: number | null;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<ResourceSiteDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (siteId === null) return;
    let cancelled = false;
    setLoading(true);
    setDetail(null);
    void fetch(`/api/resource-sites/${siteId}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as ResourceSiteDetail;
      })
      .then((body) => {
        if (!cancelled) setDetail(body);
      })
      .catch((err: unknown) => {
        if (!cancelled) notify.error(err instanceof Error ? err.message : "加载站点详情失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  return (
    <Dialog open={siteId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {detail ? (
              <span className="inline-flex items-center gap-2">
                <SiteIcon url={detail.site.iconUrl} name={detail.site.name} host={detail.site.host} />
                站点详情：{detail.site.name}
              </span>
            ) : (
              "站点详情"
            )}
          </DialogTitle>
        </DialogHeader>
        {loading || detail === null ? (
          <Spinner text="加载站点详情…" />
        ) : (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">网址</dt>
              <dd className="font-mono">
                <ExternalLink href={`https://${detail.site.host}`}>
                  {`https://${detail.site.host}`}
                </ExternalLink>
              </dd>
              <dt className="text-muted-foreground">健康</dt>
              <dd>{detail.site.healthStatus}</dd>
              <dt className="text-muted-foreground">备注</dt>
              <dd>{detail.site.remark ?? "-"}</dd>
              <dt className="text-muted-foreground">接口数</dt>
              <dd>{detail.interfaces.length}</dd>
            </dl>
            <div className="rounded-base border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>名称</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead>接口地址</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.interfaces.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="py-6 text-center text-sm text-muted-foreground">
                        该站点暂无关联接口
                      </TableCell>
                    </TableRow>
                  ) : (
                    detail.interfaces.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="font-medium">{entry.name}</TableCell>
                        <TableCell className="text-xs">
                          {entry.type} · {SITE_TYPE_LABELS[entry.type]}
                        </TableCell>
                        <TableCell className="max-w-80 truncate font-mono text-xs text-muted-foreground">
                          {entry.url}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
