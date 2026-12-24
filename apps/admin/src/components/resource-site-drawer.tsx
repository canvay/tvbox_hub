import { useEffect, useState, type FormEvent } from "react";
import {
  ConfirmDialog,
  formatSource,
  HealthBadge,
  ListingStatusBadge,
  notify,
  SourceField,
  sourcePatch,
  sourceToFormValue,
  StateEmpty,
  TimestampsCell,
} from "@/components/common";
import type { ResourceSite, ResourceSiteDetail, Site } from "@tvbox-hub/shared";
import { SITE_TYPE_LABELS } from "@tvbox-hub/shared";
import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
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
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ExternalLink } from "@/components/external-link";
import { SiteIcon } from "@/components/site-icon";
import { cn } from "@/lib/utils";

export type ResourceSiteDrawerMode = "view" | "edit";

const HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;

interface SiteFormState {
  host: string;
  name: string;
  remark: string;
  /** 来源：见 SourceField 的取值约定 */
  source: string;
}

async function fetchSiteDetail(siteId: number): Promise<ResourceSiteDetail> {
  const res = await fetch(`/api/resource-sites/${siteId}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as ResourceSiteDetail;
}

/**
 * 站点查看/编辑抽屉：右侧滑出，交互形式与频道分组编辑抽屉一致。
 * - 查看：只读展示站点信息与关联接口；
 * - 编辑：修改站点信息，从接口库搜索添加接口、删除接口及设置默认接口。
 */
export function ResourceSiteDrawer({
  siteId,
  mode,
  onClose,
  onChanged,
}: {
  siteId: number | null;
  mode: ResourceSiteDrawerMode;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const readOnly = mode === "view";
  const [detail, setDetail] = useState<ResourceSiteDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [siteForm, setSiteForm] = useState<SiteFormState>({
    host: "",
    name: "",
    remark: "",
    source: sourceToFormValue(null),
  });
  const [siteErrors, setSiteErrors] = useState<
    Partial<Record<keyof SiteFormState | "form", string>>
  >({});
  const [savingSite, setSavingSite] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [library, setLibrary] = useState<Site[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState("");
  const [pendingIds, setPendingIds] = useState<number[]>([]);
  const [adding, setAdding] = useState(false);

  const [defaultSaving, setDefaultSaving] = useState(false);
  const [deleteInterface, setDeleteInterface] = useState<Site | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (siteId === null) return;
    let cancelled = false;
    setLoading(true);
    setDetail(null);
    setSiteErrors({});
    resetAddView();
    setDeleteInterface(null);
    void fetchSiteDetail(siteId)
      .then((body) => {
        if (cancelled) return;
        setDetail(body);
        setSiteForm({
          host: body.site.host,
          name: body.site.name,
          remark: body.site.remark ?? "",
          source: sourceToFormValue(body.site.source),
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) notify.error(err instanceof Error ? err.message : "加载站点信息失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [siteId, mode]);

  function resetAddView() {
    setAddOpen(false);
    setLibrary([]);
    setLibraryQuery("");
    setPendingIds([]);
  }

  function validateSiteForm(): boolean {
    const errors: Partial<Record<keyof SiteFormState | "form", string>> = {};
    const host = siteForm.host.trim().toLowerCase();
    if (!host) errors.host = "请输入 host";
    else if (!HOST_PATTERN.test(host)) errors.host = "host 必须是域名[:端口]格式";
    if (!siteForm.name.trim()) errors.name = "请输入站点名称";
    setSiteErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSaveSite(e: FormEvent) {
    e.preventDefault();
    if (!detail || savingSite || !validateSiteForm()) return;
    setSavingSite(true);
    try {
      const res = await fetch(`/api/resource-sites/${detail.site.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: siteForm.host.trim(),
          name: siteForm.name.trim(),
          remark: siteForm.remark.trim() || null,
          ...sourcePatch(detail.site.source, siteForm.source),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as ResourceSite & { error?: string };
      if (!res.ok) {
        setSiteErrors({ form: body.error ?? "保存失败" });
        return;
      }
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              site: {
                ...prev.site,
                host: body.host,
                name: body.name,
                remark: body.remark,
                source: body.source,
                updatedAt: body.updatedAt,
              },
            }
          : prev,
      );
      setSiteForm({
        host: body.host,
        name: body.name,
        remark: body.remark ?? "",
        source: sourceToFormValue(body.source),
      });
      notify.success("站点已更新");
      await onChanged();
    } finally {
      setSavingSite(false);
    }
  }

  async function openAddInterfaces() {
    setAddOpen(true);
    setLibraryQuery("");
    setPendingIds([]);
    setLibrary([]);
    setLibraryLoading(true);
    try {
      const res = await fetch("/api/sites");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Site[] };
      setLibrary(body.items);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "加载接口库失败");
    } finally {
      setLibraryLoading(false);
    }
  }

  function closeAddInterfaces() {
    setAddOpen(false);
    setLibraryQuery("");
    setPendingIds([]);
  }

  async function confirmAddInterfaces() {
    if (!detail || pendingIds.length === 0) return;
    setAdding(true);
    try {
      const results = await Promise.all(
        pendingIds.map(async (id) => {
          const res = await fetch(`/api/sites/${id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ siteId: detail.site.id }),
          });
          if (res.ok) return null;
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          return body.error ?? `HTTP ${res.status}`;
        }),
      );
      const failed = results.filter((message): message is string => message !== null);
      let refreshed: ResourceSiteDetail | null = null;
      try {
        refreshed = await fetchSiteDetail(detail.site.id);
        setDetail(refreshed);
      } catch {
        // 刷新失败时保留当前状态，由下面的列表刷新兜底
      }
      const remainingIds = refreshed
        ? pendingIds.filter((id) => !refreshed.interfaces.some((entry) => entry.id === id))
        : pendingIds;
      const succeededIds = pendingIds.filter((id) => !remainingIds.includes(id));
      setPendingIds(remainingIds);
      if (succeededIds.length > 0) {
        setLibrary((prev) =>
          prev.map((entry) =>
            succeededIds.includes(entry.id)
              ? { ...entry, siteId: detail.site.id, siteName: detail.site.name }
              : entry,
          ),
        );
      }
      await onChanged();
      if (failed.length > 0) {
        notify.error(`部分接口添加失败：${failed[0]}`);
      } else {
        notify.success(`已添加 ${pendingIds.length} 个接口`);
        closeAddInterfaces();
      }
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "添加接口失败");
    } finally {
      setAdding(false);
    }
  }

  async function handleSetDefault(interfaceId: number) {
    if (!detail) return;
    setDefaultSaving(true);
    try {
      const res = await fetch(`/api/resource-sites/${detail.site.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defaultInterfaceId: interfaceId }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        notify.error(body.error ?? "设置默认接口失败");
        return;
      }
      setDetail((prev) =>
        prev ? { ...prev, site: { ...prev.site, defaultInterfaceId: interfaceId } } : prev,
      );
      notify.success("已设为默认接口");
      await onChanged();
    } finally {
      setDefaultSaving(false);
    }
  }

  async function handleDeleteInterface() {
    if (!deleteInterface || !detail) return;
    const target = deleteInterface;
    setDeleting(true);
    try {
      const res = await fetch(`/api/sites/${target.id}`, { method: "DELETE" });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        delistedSites?: Array<{ id: number; name: string }>;
      };
      if (!res.ok) {
        notify.error(body.error ?? "删除接口失败");
        return;
      }
      const delisted = body.delistedSites?.find((entry) => entry.id === detail.site.id);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              site: {
                ...prev.site,
                defaultInterfaceId:
                  prev.site.defaultInterfaceId === target.id ? null : prev.site.defaultInterfaceId,
                interfaceCount: Math.max(0, prev.site.interfaceCount - 1),
                ...(delisted ? { listingStatus: "unlisted" as const } : {}),
              },
              interfaces: prev.interfaces.filter((entry) => entry.id !== target.id),
            }
          : prev,
      );
      setDeleteInterface(null);
      notify.success(delisted ? `接口已删除；站点「${delisted.name}」已自动下架` : "接口已删除");
      await onChanged();
    } finally {
      setDeleting(false);
    }
  }

  const effectiveDefaultId = detail
    ? (detail.site.defaultInterfaceId ?? detail.interfaces[0]?.id ?? null)
    : null;

  const query = libraryQuery.trim().toLowerCase();
  const filteredLibrary = library.filter(
    (entry) =>
      !query || entry.name.toLowerCase().includes(query) || entry.url.toLowerCase().includes(query),
  );

  return (
    <>
      <Sheet open={siteId !== null} onOpenChange={(open) => !open && onClose()}>
        <SheetContent
          side="right"
          data-testid="resource-site-drawer"
          data-mode={mode}
          className="flex w-full flex-col gap-0 overflow-hidden sm:max-w-lg"
        >
          <div
            key={addOpen ? "add" : readOnly ? "view" : "edit"}
            className={cn(
              "flex min-h-0 flex-1 flex-col animate-in fade-in-25 duration-300 ease-out",
              addOpen ? "slide-in-from-end-24" : "slide-in-from-start-24",
            )}
          >
            {addOpen ? (
              <>
                <SheetHeader className="border-b border-border">
                  <SheetTitle>添加接口</SheetTitle>
                  <SheetDescription>
                    搜索并多选要关联到「{detail?.site.name ?? ""}
                    」的接口；属于其他站点的接口会改归本站点。
                  </SheetDescription>
                </SheetHeader>
                <div
                  data-testid="interface-add-view"
                  className="flex min-h-0 flex-1 flex-col gap-3 p-4"
                >
                  <Input
                    aria-label="搜索接口库"
                    placeholder="按接口名称或地址搜索…"
                    value={libraryQuery}
                    onChange={(e) => setLibraryQuery(e.target.value)}
                  />
                  <div className="min-h-0 flex-1 overflow-y-auto rounded-base border border-border p-1.5">
                    <ul className="flex flex-col gap-0.5">
                      {libraryLoading ? (
                        <li className="py-6 text-center text-sm text-muted-foreground">
                          加载接口库…
                        </li>
                      ) : filteredLibrary.length === 0 ? (
                        <li>
                          <StateEmpty
                            compact
                            description={
                              library.length === 0 ? "接口库还没有接口" : "没有匹配的接口"
                            }
                          />
                        </li>
                      ) : (
                        filteredLibrary.map((entry) => {
                          const added = detail?.interfaces.some((item) => item.id === entry.id);
                          const checked = !added && pendingIds.includes(entry.id);
                          return (
                            <li
                              key={entry.id}
                              className={cn(
                                "flex items-center gap-2.5 rounded-base px-2 py-1.5",
                                !added && "hover:bg-muted",
                              )}
                            >
                              <Checkbox
                                id={`interface-add-option-${entry.id}`}
                                data-testid={`interface-add-option-${entry.id}`}
                                checked={checked}
                                disabled={added}
                                onCheckedChange={(value) =>
                                  setPendingIds((prev) =>
                                    value === true
                                      ? prev.includes(entry.id)
                                        ? prev
                                        : [...prev, entry.id]
                                      : prev.filter((id) => id !== entry.id),
                                  )
                                }
                                aria-label={`选择接口 ${entry.name}`}
                              />
                              <Label
                                htmlFor={`interface-add-option-${entry.id}`}
                                className={cn(
                                  "flex min-w-0 flex-1 flex-col",
                                  added ? "cursor-default" : "cursor-pointer",
                                )}
                              >
                                <span className="flex items-center gap-2 text-sm font-medium">
                                  <span className="truncate">{entry.name}</span>
                                  {added && (
                                    <Badge variant="outline" className="shrink-0 text-xs">
                                      已添加
                                    </Badge>
                                  )}
                                  {!added && entry.siteId && (
                                    <Badge variant="outline" className="shrink-0 text-xs">
                                      所属：{entry.siteName ?? `站点 #${entry.siteId}`}
                                    </Badge>
                                  )}
                                </span>
                                <span className="truncate text-xs text-subtle">
                                  {entry.type} · {SITE_TYPE_LABELS[entry.type]}
                                </span>
                                <span className="truncate font-mono text-xs text-muted-foreground">
                                  {entry.url}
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
                  <Button variant="secondary" onClick={closeAddInterfaces}>
                    取消
                  </Button>
                  <Button
                    data-testid="interface-add-confirm"
                    disabled={pendingIds.length === 0 || adding}
                    onClick={() => void confirmAddInterfaces()}
                  >
                    添加{pendingIds.length > 0 ? `（${pendingIds.length}）` : ""}
                  </Button>
                </SheetFooter>
              </>
            ) : (
              <>
                <SheetHeader className="border-b border-border">
                  <SheetTitle className="flex items-center gap-2">
                    {readOnly ? "查看站点" : "编辑站点"}
                    {!readOnly && detail && (
                      <ListingStatusBadge status={detail.site.listingStatus} />
                    )}
                  </SheetTitle>
                  <SheetDescription>
                    {readOnly
                      ? "只读查看站点信息与关联接口。"
                      : "修改站点信息，或搜索接口库添加、删除接口；可设置默认接口。"}
                  </SheetDescription>
                </SheetHeader>

                {loading || detail === null ? (
                  <div className="flex-1 p-4">
                    {loading ? (
                      <Spinner text="加载站点信息…" />
                    ) : (
                      <StateEmpty description="无法加载站点信息" />
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
                      {readOnly ? (
                        <div className="flex flex-col gap-3">
                          <div className="flex items-center gap-2 text-base font-medium">
                            <SiteIcon
                              url={detail.site.iconUrl}
                              name={detail.site.name}
                              host={detail.site.host}
                            />
                            {detail.site.name}
                          </div>
                          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-base border border-border px-3 py-2 text-sm">
                            <dt className="text-muted-foreground">网址</dt>
                            <dd className="min-w-0 truncate font-mono text-xs">
                              <ExternalLink href={`https://${detail.site.host}`}>
                                {`https://${detail.site.host}`}
                              </ExternalLink>
                            </dd>
                            <dt className="text-muted-foreground">健康</dt>
                            <dd className="flex items-center gap-1.5">
                              <HealthBadge status={detail.site.healthStatus} />
                              {detail.site.lastCheck?.latencyMs != null && (
                                <span className="tabular-nums text-xs text-muted-foreground">
                                  {detail.site.lastCheck.latencyMs}ms
                                </span>
                              )}
                            </dd>
                            <dt className="text-muted-foreground">上架状态</dt>
                            <dd>
                              <ListingStatusBadge status={detail.site.listingStatus} />
                            </dd>
                            <dt className="text-muted-foreground">备注</dt>
                            <dd className="min-w-0 truncate">{detail.site.remark ?? "-"}</dd>
                            <dt className="text-muted-foreground">来源</dt>
                            <dd className="min-w-0 truncate">{formatSource(detail.site.source)}</dd>
                            <dt className="text-muted-foreground">时间</dt>
                            <dd className="text-xs text-muted-foreground">
                              <TimestampsCell
                                createdAt={detail.site.createdAt}
                                updatedAt={detail.site.updatedAt}
                                showCreated
                              />
                            </dd>
                          </dl>
                        </div>
                      ) : (
                        <form id="resource-site-edit-form" onSubmit={handleSaveSite}>
                          <FieldGroup>
                            <Field data-invalid={!!siteErrors.host}>
                              <FieldLabel htmlFor="drawer-site-host">Host</FieldLabel>
                              <Input
                                id="drawer-site-host"
                                placeholder="如：example.com 或 example.com:8080"
                                value={siteForm.host}
                                onChange={(e) => {
                                  setSiteForm({ ...siteForm, host: e.target.value });
                                  if (siteErrors.host) {
                                    setSiteErrors((prev) => ({ ...prev, host: undefined }));
                                  }
                                }}
                                aria-invalid={!!siteErrors.host}
                                aria-describedby={
                                  siteErrors.host ? "drawer-site-host-error" : undefined
                                }
                              />
                              {siteErrors.host && (
                                <FieldError id="drawer-site-host-error">
                                  {siteErrors.host}
                                </FieldError>
                              )}
                            </Field>
                            <Field data-invalid={!!siteErrors.name}>
                              <FieldLabel htmlFor="drawer-site-name">站点名称</FieldLabel>
                              <Input
                                id="drawer-site-name"
                                placeholder="显示在 TVBox 站点列表中"
                                maxLength={100}
                                value={siteForm.name}
                                onChange={(e) => {
                                  setSiteForm({ ...siteForm, name: e.target.value });
                                  if (siteErrors.name) {
                                    setSiteErrors((prev) => ({ ...prev, name: undefined }));
                                  }
                                }}
                                aria-invalid={!!siteErrors.name}
                                aria-describedby={
                                  siteErrors.name ? "drawer-site-name-error" : undefined
                                }
                              />
                              {siteErrors.name && (
                                <FieldError id="drawer-site-name-error">
                                  {siteErrors.name}
                                </FieldError>
                              )}
                            </Field>
                            <SourceField
                              id="drawer-site-source"
                              value={siteForm.source}
                              onChange={(value) =>
                                setSiteForm((prev) => ({ ...prev, source: value }))
                              }
                              allowUnset
                            />
                            <Field>
                              <FieldLabel htmlFor="drawer-site-remark">备注</FieldLabel>
                              <Textarea
                                id="drawer-site-remark"
                                rows={2}
                                maxLength={500}
                                value={siteForm.remark}
                                onChange={(e) =>
                                  setSiteForm({ ...siteForm, remark: e.target.value })
                                }
                              />
                            </Field>
                            {siteErrors.form && <FieldError>{siteErrors.form}</FieldError>}
                          </FieldGroup>
                        </form>
                      )}

                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold">
                            接口{" "}
                            <span className="font-normal tabular-nums text-muted-foreground">
                              {detail.interfaces.length} 个
                            </span>
                          </h3>
                          {!readOnly && (
                            <Button
                              variant="secondary"
                              size="sm"
                              data-testid="open-add-interfaces"
                              onClick={() => void openAddInterfaces()}
                            >
                              <Plus />
                              添加接口
                            </Button>
                          )}
                        </div>

                        {detail.interfaces.length === 0 ? (
                          <StateEmpty
                            compact
                            description={
                              readOnly
                                ? "该站点还没有关联接口。"
                                : "该站点还没有关联接口，可点击「添加接口」从接口库搜索添加。"
                            }
                          />
                        ) : (
                          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-base border border-border">
                            {detail.interfaces.map((entry) => {
                              const isEffectiveDefault = entry.id === effectiveDefaultId;
                              return (
                                <li key={entry.id} className="flex items-start gap-2 px-3 py-2">
                                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <div className="flex min-w-0 items-center gap-1.5 text-sm">
                                      <span className="truncate font-medium">{entry.name}</span>
                                      <Badge variant="outline" className="shrink-0 text-xs">
                                        {entry.type} · {SITE_TYPE_LABELS[entry.type]}
                                      </Badge>
                                      <ListingStatusBadge
                                        status={entry.listingStatus}
                                        className="shrink-0 text-xs"
                                      />
                                      {isEffectiveDefault && (
                                        <Badge variant="primary" className="shrink-0 text-xs">
                                          默认
                                        </Badge>
                                      )}
                                    </div>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span className="block truncate font-mono text-xs text-muted-foreground">
                                          {entry.url}
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent className="max-w-none whitespace-nowrap">
                                        {entry.url}
                                      </TooltipContent>
                                    </Tooltip>
                                  </div>
                                  {!readOnly && (
                                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                                      {entry.listingStatus !== "listed" && (
                                        <span className="text-xs text-muted-foreground">
                                          未上架，不能设为默认
                                        </span>
                                      )}
                                      {(!isEffectiveDefault ||
                                        entry.listingStatus !== "listed") && (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          disabled={
                                            defaultSaving ||
                                            isEffectiveDefault ||
                                            entry.listingStatus !== "listed"
                                          }
                                          title={
                                            entry.listingStatus !== "listed"
                                              ? "未上架，不能设为默认"
                                              : undefined
                                          }
                                          onClick={() => void handleSetDefault(entry.id)}
                                        >
                                          设为默认
                                        </Button>
                                      )}
                                      <Button
                                        variant="link-danger"
                                        size="icon-sm"
                                        aria-label={`删除接口 ${entry.name}`}
                                        title="删除接口"
                                        onClick={() => setDeleteInterface(entry)}
                                      >
                                        <Trash2 />
                                      </Button>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>

                    <SheetFooter className="flex-row justify-end border-t border-border">
                      {readOnly ? (
                        <Button variant="secondary" onClick={onClose}>
                          关闭
                        </Button>
                      ) : (
                        <>
                          <Button variant="secondary" onClick={onClose}>
                            取消
                          </Button>
                          <Button
                            type="submit"
                            form="resource-site-edit-form"
                            disabled={savingSite}
                          >
                            {savingSite && <Spinner className="py-0" />}
                            保存
                          </Button>
                        </>
                      )}
                    </SheetFooter>
                  </>
                )}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={deleteInterface !== null}
        onOpenChange={(open) => !open && setDeleteInterface(null)}
        title="确认删除该接口？"
        description={
          <>
            删除后「{deleteInterface?.name ?? ""}
            」将从所有方案成员中移除；所属站点的检测记录不受影响。
            {deleteInterface && deleteInterface.id === effectiveDefaultId && detail && (
              <span className="mt-2 block font-medium text-destructive">
                该接口是站点「{detail.site.name}」的默认接口，删除后站点将自动下架
              </span>
            )}
          </>
        }
        confirmLabel="确定删除"
        busy={deleting}
        onConfirm={() => void handleDeleteInterface()}
      />
    </>
  );
}
