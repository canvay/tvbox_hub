import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { notify, StateEmpty } from "@/components/common";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type {
  FlagPoolItem,
  JarBoundInterface,
  PoolReference,
  SettingsPoolsResponse,
  SpiderJarPoolItem,
  WallpaperPoolItem,
} from "@tvbox-hub/shared";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExternalLink } from "@/components/external-link";

/** 池类型：决定 API 路径与条目形态（flags 只有值，其余为名称 + 地址） */
export type PoolKind = "flags" | "wallpapers" | "spider-jars";

type PoolItem = FlagPoolItem | WallpaperPoolItem | SpiderJarPoolItem;

/** PoolKind → 服务端响应字段名（spider jar 的 URL 段与字段名不同） */
const RESPONSE_KEY: Record<PoolKind, keyof SettingsPoolsResponse> = {
  flags: "flags",
  wallpapers: "wallpapers",
  "spider-jars": "spiderJars",
};

/** 每池的展示配置：标题、说明、表单与确认文案 */
const POOL_META: Record<
  PoolKind,
  {
    title: string;
    description: string;
    path: string;
    kindLabel: string;
    nameLabel?: string;
    urlLabel?: string;
    emptyHint: string;
    deleteHint: string;
  }
> = {
  flags: {
    title: "Flags 池",
    description: "方案可多选；值全局唯一，改名后引用方案自动跟随。",
    path: "flags",
    kindLabel: "flag",
    emptyHint: "还没有 flag，添加一个后方案编辑器即可勾选",
    deleteHint: "删除后，引用它的方案将不再包含该 flag。",
  },
  wallpapers: {
    title: "壁纸池",
    description: "每个方案最多选一张；删除被引用的壁纸会让方案回退为不设置。",
    path: "wallpapers",
    kindLabel: "壁纸",
    nameLabel: "壁纸名称",
    urlLabel: "壁纸地址",
    emptyHint: "还没有壁纸",
    deleteHint: "删除后，引用它的方案壁纸将回退为「不设置」。",
  },
  "spider-jars": {
    title: "Spider jar 池",
    description: "每个方案最多选一个；地址可带 md5 后缀约定。",
    path: "spider-jars",
    kindLabel: "Spider",
    nameLabel: "Spider 名称",
    urlLabel: "Spider 地址",
    emptyHint: "还没有 spider jar",
    deleteHint: "删除后，引用它的方案 spider 将回退为空。",
  },
};

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** 条目行：主信息 + 编辑/删除（行内不展示方案引用，删除确认时才提示） */
function PoolRow({
  label,
  sub,
  mono,
  editLabel,
  onEdit,
  onDelete,
}: {
  label: string;
  sub?: ReactNode;
  mono?: boolean;
  editLabel: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="flex items-start gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className={mono ? "font-mono text-sm" : "text-sm font-medium"}>{label}</div>
        {sub && <div className="truncate font-mono text-xs text-subtle">{sub}</div>}
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`编辑 ${editLabel}`}
        title="编辑"
        onClick={onEdit}
      >
        <Pencil />
      </Button>
      <Button
        variant="link-danger"
        size="icon"
        aria-label={`删除 ${editLabel}`}
        title="删除"
        onClick={onDelete}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

/** Jar 包表格行：标题 / 地址 / md5 / 接口（可点击查看列表）/ 操作 */
function JarRow({
  item,
  onViewInterfaces,
  onEdit,
  onDelete,
}: {
  item: SpiderJarPoolItem;
  onViewInterfaces: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <TableRow>
      <TableCell className="font-medium">{item.name}</TableCell>
      <TableCell className="max-w-96 truncate font-mono text-xs text-muted-foreground">
        <ExternalLink href={item.url} />
      </TableCell>
      <TableCell className="font-mono text-xs">{item.md5 || "—"}</TableCell>
      <TableCell className="tabular-nums">
        <button
          type="button"
          className="cursor-pointer underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label={`查看 ${item.name} 包含的接口`}
          title="查看包含的接口"
          onClick={onViewInterfaces}
        >
          {item.interfaceCount}
        </button>
      </TableCell>
      <TableCell>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={`编辑 Jar 包 ${item.name}`}
            title="编辑"
            onClick={onEdit}
          >
            <Pencil />
          </Button>
          <Button
            variant="link-danger"
            size="icon"
            aria-label={`删除 Jar 包 ${item.name}`}
            title="删除"
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

/** 新增 / 编辑弹窗状态：null 为关闭；两态共用同一组表单字段，编辑态额外带条目 id */
type FormFields = { value: string; name: string; url: string; md5: string };
type FormState = FormFields & ({ mode: "add" } | { mode: "edit"; id: number });

const EMPTY_FIELDS: FormFields = { value: "", name: "", url: "", md5: "" };

interface DeleteTarget {
  id: number;
  label: string;
  profiles: PoolReference[];
}

/**
 * 设置项池独立页（票 24）：按 kind 渲染单一池的维护界面。
 * 原「配置设置」一页三池，现三页共用本组件；服务端 API 不变。
 */
function PoolPagePage({ kind }: { kind: PoolKind }) {
  const meta = POOL_META[kind];
  const isFlags = kind === "flags";
  const [items, setItems] = useState<PoolItem[]>([]);
  const [loading, setLoading] = useState(true);

  /* 新增 / 编辑弹窗、删除确认 */
  const [form, setForm] = useState<FormState | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [busy, setBusy] = useState(false);
  /* 查看 Jar 包包含的接口：弹窗目标包 + 接口列表 */
  const [viewingJar, setViewingJar] = useState<{ id: number; name: string } | null>(null);
  const [jarInterfaces, setJarInterfaces] = useState<JarBoundInterface[]>([]);
  const [viewingLoading, setViewingLoading] = useState(false);

  async function openInterfaces(jar: SpiderJarPoolItem) {
    setViewingJar({ id: jar.id, name: jar.name });
    setJarInterfaces([]);
    setViewingLoading(true);
    try {
      const res = await fetch(`/api/settings-pools/spider-jars/${jar.id}/interfaces`);
      if (res.ok) {
        const body = (await res.json()) as { items: JarBoundInterface[] };
        setJarInterfaces(body.items);
      } else {
        notify.error("加载包内接口失败");
      }
    } finally {
      setViewingLoading(false);
    }
  }

  const load = useCallback(async () => {
    const res = await fetch("/api/settings-pools");
    if (res.ok) {
      const body = (await res.json()) as SettingsPoolsResponse;
      setItems(body[RESPONSE_KEY[kind]]);
    }
  }, [kind]);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      await load();
      setLoading(false);
    })();
  }, [load]);

  async function handleError(res: Response, fallback: string) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    notify.error(body.error ?? fallback);
  }

  /** 弹窗提交：编辑态 PUT 到条目地址，新增态 POST 到池地址 */
  async function submitForm(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const value = form.value.trim();
    const name = form.name.trim();
    const url = form.url.trim();
    if (isFlags) {
      if (!value) return notify.error("flag 值不能为空");
      if (/\s/.test(form.value)) return notify.error("flag 值不能包含空白字符");
    } else {
      if (!name) return notify.error(`${meta.kindLabel}名称不能为空`);
      if (!url) return notify.error(`${meta.kindLabel}地址不能为空`);
      if (!isHttpUrl(url)) {
        return notify.error(`${meta.kindLabel}地址必须是 http(s):// 开头的 URL`);
      }
    }
    const isEdit = form.mode === "edit";
    setBusy(true);
    try {
      const res = await fetch(`/api/settings-pools/${meta.path}${isEdit ? `/${form.id}` : ""}`, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isFlags
            ? { value }
            : kind === "spider-jars"
              ? { name, url, md5: form.md5.trim() }
              : { name, url },
        ),
      });
      if (!res.ok) return handleError(res, isEdit ? "保存失败" : "添加失败");
      notify.success(
        isEdit ? "已保存" : isFlags ? `已添加 flag：${value}` : `已添加${meta.kindLabel}：${name}`,
      );
      setForm(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/settings-pools/${meta.path}/${deleting.id}`, {
        method: "DELETE",
      });
      if (!res.ok) return handleError(res, "删除失败");
      notify.success("已删除");
      setDeleting(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner text={`加载${meta.title}…`} />;

  return (
    <>
      <Card className={kind === "spider-jars" ? undefined : "max-w-3xl"}>
        <CardHeader>
          <div>
            <CardTitle>
              {meta.title}（{items.length}）
            </CardTitle>
            <CardDescription>{meta.description}</CardDescription>
          </div>
          <Button onClick={() => setForm({ mode: "add", ...EMPTY_FIELDS })}>
            <Plus />
            添加
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {items.length === 0 ? (
            <StateEmpty description="{meta.emptyHint}" />
          ) : kind === "spider-jars" ? (
            <div className="rounded-base border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>标题</TableHead>
                    <TableHead>地址</TableHead>
                    <TableHead>md5</TableHead>
                    <TableHead>接口</TableHead>
                    <TableHead className="w-24">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    if (!("md5" in item)) return null;
                    return (
                      <JarRow
                        key={item.id}
                        item={item}
                        onViewInterfaces={() => void openInterfaces(item)}
                        onEdit={() =>
                          setForm({
                            mode: "edit",
                            id: item.id,
                            value: "",
                            name: item.name,
                            url: item.url,
                            md5: item.md5 ?? "",
                          })
                        }
                        onDelete={() =>
                          setDeleting({ id: item.id, label: item.name, profiles: item.profiles })
                        }
                      />
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <ul className="divide-y divide-border rounded-base border border-border">
              {items.map((item) => (
                <PoolRow
                  key={item.id}
                  label={"value" in item ? item.value : item.name}
                  mono={isFlags}
                  sub={
                    "url" in item ? (
                      <ExternalLink href={item.url} className="text-subtle" />
                    ) : undefined
                  }
                  editLabel={`${meta.kindLabel} ${"value" in item ? item.value : item.name}`}
                  onEdit={() =>
                    setForm({
                      mode: "edit",
                      id: item.id,
                      value: "value" in item ? item.value : "",
                      name: "name" in item ? item.name : "",
                      url: "url" in item ? item.url : "",
                      md5: "md5" in item ? (item.md5 ?? "") : "",
                    })
                  }
                  onDelete={() =>
                    setDeleting({
                      id: item.id,
                      label: "value" in item ? item.value : item.name,
                      profiles: item.profiles,
                    })
                  }
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* 新增 / 编辑弹窗 */}
      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{form?.mode === "edit" ? "编辑" : "新增"}{meta.kindLabel}</DialogTitle>
          </DialogHeader>
          {form && (
            <form onSubmit={(e) => void submitForm(e)} className="flex flex-col gap-4">
              {isFlags ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pool-form-value">
                    {form.mode === "add" ? "新增 flag" : "flag 值"}
                  </Label>
                  <Input
                    id="pool-form-value"
                    placeholder={form.mode === "add" ? "新 flag 值，如 youku" : undefined}
                    value={form.value}
                    onChange={(e) => setForm({ ...form, value: e.target.value })}
                  />
                  {form.mode === "edit" && (
                    <p className="text-xs text-subtle">改名后，引用该 flag 的方案输出会自动使用新值。</p>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pool-form-name">{meta.nameLabel}</Label>
                    <Input
                      id="pool-form-name"
                      placeholder={
                        form.mode === "add"
                          ? `${meta.kindLabel}名称，如 ${kind === "wallpapers" ? "客厅默认" : "社区 jar"}`
                          : undefined
                      }
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pool-form-url">{meta.urlLabel}</Label>
                    <Input
                      id="pool-form-url"
                      placeholder={
                        form.mode === "add"
                          ? `https://…/${kind === "wallpapers" ? "wallpaper.jpg" : "spider.jar"}`
                          : undefined
                      }
                      value={form.url}
                      onChange={(e) => setForm({ ...form, url: e.target.value })}
                    />
                  </div>
                  {kind === "spider-jars" && (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="pool-form-md5">md5（可选）</Label>
                      <Input
                        id="pool-form-md5"
                        placeholder="粘贴带 ;md5; 后缀的地址会自动解析，也可手工填写"
                        value={form.md5}
                        onChange={(e) => setForm({ ...form, md5: e.target.value })}
                      />
                    </div>
                  )}
                </>
              )}
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setForm(null)}>
                  取消
                </Button>
                <Button type="submit" disabled={busy}>
                  确定
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* 查看 Jar 包包含的 Java 接口 */}
      <Dialog open={viewingJar !== null} onOpenChange={(open) => !open && setViewingJar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>「{viewingJar?.name}」包含的接口</DialogTitle>
          </DialogHeader>
          {viewingLoading ? (
            <Spinner text="加载包内接口…" />
          ) : jarInterfaces.length === 0 ? (
            <StateEmpty description="该 Jar 包暂无绑定的 Java 站点接口" />
          ) : (
            <ul className="divide-y divide-border rounded-base border border-border">
              {jarInterfaces.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-0.5 px-3 py-2">
                  <span className="text-sm font-medium">{entry.siteName ?? entry.name}</span>
                  <span className="truncate font-mono text-xs text-subtle">{entry.url}</span>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除确认（含引用提示） */}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除「{deleting?.label}」？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && deleting.profiles.length > 0 && (
                <span className="block text-warning">
                  它正被 {deleting.profiles.map((p) => p.name).join("、")} 引用。
                </span>
              )}
              {meta.deleteHint}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void confirmDelete()}>
              确定
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}


export default function PoolPage(props: ComponentProps<typeof PoolPagePage>) {
  return (
    <PageShell>
      <PoolPagePage {...props} />
    </PageShell>
  );
}
