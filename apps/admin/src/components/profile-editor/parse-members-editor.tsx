import { useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2, X } from "lucide-react";
import type { FlagPoolItem, Parse } from "@tvbox-hub/shared";
import { PARSE_TYPE_LABELS } from "@tvbox-hub/shared";
import { ConfirmDialog, NameCell, notify, StateEmpty } from "@/components/common";
import { DataTableView, columnWidth, useDataTable } from "@/components/data-table";
import { ExternalLink } from "@/components/external-link";
import { Section } from "@/components/profile-editor/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** 方案「视频解析」编辑区：仅展示当前方案已选解析接口（可从库添加/删除）+ 解析标记已选/标记库剩余 */
export function ParseMembersEditor({
  parses,
  parseIds,
  onParseIdsChange,
  onReloadParses,
  flagItems,
  flagValues,
  onFlagValuesChange,
}: {
  parses: Parse[];
  parseIds: Set<number>;
  onParseIdsChange: (next: Set<number>) => void;
  onReloadParses: () => Promise<void>;
  flagItems: FlagPoolItem[];
  flagValues: string[];
  onFlagValuesChange: (next: string[]) => void;
}) {
  /* ---------------- 解析接口 ---------------- */
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [pendingIds, setPendingIds] = useState<number[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<Parse | null>(null);
  const [parseBusy, setParseBusy] = useState(false);

  function openAddDrawer() {
    setAddQuery("");
    setPendingIds([]);
    setAddDrawerOpen(true);
  }

  function confirmAddParses() {
    if (pendingIds.length === 0) return;
    const next = new Set(parseIds);
    for (const id of pendingIds) next.add(id);
    onParseIdsChange(next);
    setAddDrawerOpen(false);
  }

  async function confirmDeleteParse() {
    if (!deleteTarget) return;
    setParseBusy(true);
    try {
      const res = await fetch(`/api/parses/${deleteTarget.id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        notify.error(body.error ?? "删除失败");
        return;
      }
      notify.success("解析接口已删除");
      if (parseIds.has(deleteTarget.id)) {
        const next = new Set(parseIds);
        next.delete(deleteTarget.id);
        onParseIdsChange(next);
      }
      setDeleteTarget(null);
      await onReloadParses();
    } finally {
      setParseBusy(false);
    }
  }

  const parseById = new Map(parses.map((parse) => [parse.id, parse] as const));
  const selectedParses = [...parseIds]
    .map((id) => parseById.get(id))
    .filter((parse): parse is Parse => parse !== undefined);

  const parseColumns: ColumnDef<Parse>[] = [
    {
      id: "name",
      accessorKey: "name",
      header: "名称",
      cell: ({ row }) => <NameCell name={row.original.name} className="font-medium" />,
      meta: { label: "名称", className: columnWidth.name, tdClassName: "truncate" },
    },
    {
      id: "type",
      accessorKey: "type",
      header: "类型",
      cell: ({ row }) => (
        <Badge variant="outline">
          {row.original.type} · {PARSE_TYPE_LABELS[row.original.type]}
        </Badge>
      ),
      meta: { label: "类型", className: columnWidth.compact },
    },
    {
      id: "url",
      accessorKey: "url",
      header: "地址",
      cell: ({ row }) => <ExternalLink href={row.original.url} className="text-muted-foreground" />,
      meta: {
        label: "地址",
        className: columnWidth.address,
        tdClassName: "truncate font-mono text-xs text-muted-foreground",
      },
    },
    {
      id: "actions",
      header: () => null,
      meta: { className: columnWidth.actions },
      cell: ({ row }) => (
        <Button
          variant="link-danger"
          size="icon-sm"
          aria-label={`删除 ${row.original.name}`}
          title="删除"
          data-testid={`parse-delete-${row.original.id}`}
          onClick={() => setDeleteTarget(row.original)}
        >
          <Trash2 />
        </Button>
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  const { table: parseTable } = useDataTable({
    data: selectedParses,
    columns: parseColumns,
    getRowId: (parse) => String(parse.id),
    initialPageSize: Number.MAX_SAFE_INTEGER,
    enableRowSelection: false,
  });

  const parseQuery = addQuery.trim().toLowerCase();
  const filteredParseLibrary = parses.filter(
    (parse) =>
      !parseQuery ||
      parse.name.toLowerCase().includes(parseQuery) ||
      parse.url.toLowerCase().includes(parseQuery),
  );

  /* ---------------- 解析标记 ---------------- */
  const selectedFlags = flagItems.filter((flag) => flagValues.includes(flag.value));
  const remainingFlags = flagItems.filter((flag) => !flagValues.includes(flag.value));

  return (
    <>
      <Section
        title="解析接口"
        action={
          <Button size="sm" variant="secondary" data-testid="add-parse" onClick={openAddDrawer}>
            <Plus />
            添加
          </Button>
        }
      >
        <DataTableView
          table={parseTable}
          showPagination={false}
          empty={<StateEmpty compact description="未添加解析接口——点右上角「添加」" />}
        />
      </Section>

      <Section title={`解析标记（已选 ${flagValues.length}）`}>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-muted-foreground">当前方案标记</span>
          <div className="flex min-h-12 flex-wrap items-start gap-2 rounded-base border border-border p-3">
            {selectedFlags.length === 0 ? (
              <span className="text-sm text-subtle">未选择解析标记</span>
            ) : (
              selectedFlags.map((flag) => (
                <span
                  key={flag.id}
                  data-testid={`flag-selected-${flag.value}`}
                  className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 py-0.5 pr-1 pl-2 text-xs font-medium"
                >
                  <span className="font-mono">{flag.value}</span>
                  <button
                    type="button"
                    aria-label={`移除标记 ${flag.value}`}
                    title="从当前方案移除"
                    onClick={() =>
                      onFlagValuesChange(flagValues.filter((value) => value !== flag.value))
                    }
                    className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted-foreground/15 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))
            )}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-muted-foreground">标记库中剩余</span>
          <div className="flex min-h-12 flex-wrap items-start gap-2 rounded-base border border-border p-3">
            {remainingFlags.length === 0 ? (
              <StateEmpty
                compact
                description={
                  flagItems.length === 0
                    ? "还没有解析标记——请到「视频解析」页添加"
                    : "标记库中的标记都已加入当前方案"
                }
              />
            ) : (
              remainingFlags.map((flag) => (
                <span
                  key={flag.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted py-0.5 pr-2 pl-1.5 text-xs font-medium"
                >
                  <Checkbox
                    id={`flag-${flag.value}`}
                    data-testid={`flag-checkbox-${flag.value}`}
                    checked={false}
                    onCheckedChange={(checked) => {
                      if (checked === true && !flagValues.includes(flag.value)) {
                        onFlagValuesChange([...flagValues, flag.value]);
                      }
                    }}
                    className="size-3.5"
                  />
                  <Label
                    htmlFor={`flag-${flag.value}`}
                    className="cursor-pointer font-mono text-xs font-medium"
                  >
                    {flag.value}
                  </Label>
                </span>
              ))
            )}
          </div>
        </div>
      </Section>

      {/* 从解析接口库添加抽屉 */}
      <Sheet
        open={addDrawerOpen}
        onOpenChange={(open) => {
          setAddDrawerOpen(open);
          if (!open) setAddQuery("");
        }}
      >
        <SheetContent
          side="right"
          data-testid="parse-add-drawer"
          className="flex w-full flex-col gap-0 sm:max-w-lg"
        >
          <SheetHeader className="border-b border-border">
            <SheetTitle>添加解析接口</SheetTitle>
            <SheetDescription>从解析接口库搜索并多选要加入当前方案的接口。</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
            <Input
              aria-label="搜索解析接口"
              placeholder="搜索名称或地址…"
              value={addQuery}
              onChange={(e) => setAddQuery(e.target.value)}
            />
            <div className="min-h-0 flex-1 overflow-y-auto rounded-base border border-border p-1.5">
              <ul className="flex flex-col gap-0.5">
                {filteredParseLibrary.length === 0 ? (
                  <li>
                    <StateEmpty
                      compact
                      description={
                        parses.length === 0
                          ? "解析接口库还没有接口——请先到「视频解析」页添加"
                          : "没有匹配的解析接口"
                      }
                    />
                  </li>
                ) : (
                  filteredParseLibrary.map((parse) => {
                    const added = parseIds.has(parse.id);
                    const checked = !added && pendingIds.includes(parse.id);
                    return (
                      <li
                        key={parse.id}
                        className={cn(
                          "flex items-center gap-2.5 rounded-base px-2 py-1.5",
                          !added && "hover:bg-muted",
                        )}
                      >
                        <Checkbox
                          id={`parse-option-${parse.id}`}
                          data-testid={`parse-option-${parse.id}`}
                          checked={checked}
                          disabled={added}
                          onCheckedChange={(value) =>
                            setPendingIds((prev) =>
                              value === true
                                ? prev.includes(parse.id)
                                  ? prev
                                  : [...prev, parse.id]
                                : prev.filter((id) => id !== parse.id),
                            )
                          }
                          aria-label={`选择解析接口 ${parse.name}`}
                        />
                        <Label
                          htmlFor={`parse-option-${parse.id}`}
                          className={cn(
                            "flex min-w-0 flex-1 flex-col",
                            added ? "cursor-default" : "cursor-pointer",
                          )}
                        >
                          <span className="flex items-center gap-2 text-sm font-medium">
                            {parse.name}
                            {added && (
                              <Badge variant="outline" className="text-xs">
                                已添加
                              </Badge>
                            )}
                          </span>
                          <span className="flex min-w-0 items-center gap-2">
                            <Badge variant="outline" className="shrink-0 text-xs">
                              {parse.type} · {PARSE_TYPE_LABELS[parse.type]}
                            </Badge>
                            <span className="truncate font-mono text-xs text-subtle">
                              {parse.url}
                            </span>
                          </span>
                        </Label>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </div>
          <SheetFooter className="flex-row justify-end border-t border-border">
            <Button variant="secondary" onClick={() => setAddDrawerOpen(false)}>
              取消
            </Button>
            <Button
              data-testid="parse-add-confirm"
              disabled={pendingIds.length === 0}
              onClick={confirmAddParses}
            >
              添加{pendingIds.length > 0 ? `（${pendingIds.length}）` : ""}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除该解析接口？"
        description={`删除后${deleteTarget ? `「${deleteTarget.name}」` : ""}将从所有方案成员中移除。`}
        busy={parseBusy}
        onConfirm={() => void confirmDeleteParse()}
      />
    </>
  );
}
