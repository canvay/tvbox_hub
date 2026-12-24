import { useEffect, useState } from "react";
import { notify, StateEmpty } from "@/components/common";
import { DataTableView, useDataTable, columnWidth } from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import type { ResourceSiteDetail } from "@tvbox-hub/shared";
import { SITE_TYPE_LABELS } from "@tvbox-hub/shared";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { SiteIcon } from "@/components/site-icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * 站点详情弹窗：全量展示站点下挂载的接口列表。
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

  const columns: ColumnDef<ResourceSiteDetail["interfaces"][number]>[] = [
    {
      accessorKey: "name",
      header: "名称",
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate" },
    },
    {
      accessorKey: "type",
      header: "类型",
      cell: ({ row }) => `${row.original.type} · ${SITE_TYPE_LABELS[row.original.type]}`,
      meta: { label: "类型", className: columnWidth.short, tdClassName: "truncate text-xs" },
    },
    {
      accessorKey: "url",
      header: "接口地址",
      cell: ({ row }) => (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="block truncate font-mono text-xs text-muted-foreground">
              {row.original.url}
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-none whitespace-nowrap">
            {row.original.url}
          </TooltipContent>
        </Tooltip>
      ),
      meta: {
        label: "接口地址",
        className: columnWidth.address,
        tdClassName: "truncate",
      },
    },
  ];

  const { table } = useDataTable({
    data: detail?.interfaces ?? [],
    columns,
    getRowId: (entry) => String(entry.id),
    initialPageSize: Number.MAX_SAFE_INTEGER,
  });

  return (
    <Dialog open={siteId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {detail ? (
              <span className="inline-flex items-center gap-2">
                <SiteIcon
                  url={detail.site.iconUrl}
                  name={detail.site.name}
                  host={detail.site.host}
                />
                接口列表 · {detail.site.name}
              </span>
            ) : (
              "接口列表"
            )}
          </DialogTitle>
        </DialogHeader>
        {loading || detail === null ? (
          <Spinner text="加载接口列表…" />
        ) : (
          <DataTableView
            table={table}
            showPagination={false}
            empty={<StateEmpty description="该站点暂无关联接口" />}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
