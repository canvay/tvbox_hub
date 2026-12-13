import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type {
  FlagPoolItem,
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

interface EditDraft {
  id: number;
  value: string;
  name: string;
  url: string;
}

interface DeleteTarget {
  id: number;
  label: string;
  profiles: PoolReference[];
}

/**
 * 设置项池独立页（票 24）：按 kind 渲染单一池的维护界面。
 * 原「配置设置」一页三池，现三页共用本组件；服务端 API 不变。
 */
export default function PoolPage({ kind }: { kind: PoolKind }) {
  const meta = POOL_META[kind];
  const isFlags = kind === "flags";
  const [items, setItems] = useState<PoolItem[]>([]);
  const [loading, setLoading] = useState(true);

  /* 新增表单 */
  const [flagValue, setFlagValue] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");

  /* 编辑 / 删除 */
  const [edit, setEdit] = useState<EditDraft | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [busy, setBusy] = useState(false);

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
    toast.error(body.error ?? fallback);
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (isFlags) {
      const value = flagValue.trim();
      if (!value) return toast.error("flag 值不能为空");
      if (/\s/.test(flagValue)) return toast.error("flag 值不能包含空白字符");
      const res = await fetch("/api/settings-pools/flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      });
      if (!res.ok) return handleError(res, "添加失败");
      setFlagValue("");
      toast.success(`已添加 flag：${value}`);
    } else {
      if (!name.trim()) return toast.error(`${meta.kindLabel}名称不能为空`);
      if (!url.trim()) return toast.error(`${meta.kindLabel}地址不能为空`);
      if (!isHttpUrl(url.trim())) {
        return toast.error(`${meta.kindLabel}地址必须是 http(s):// 开头的 URL`);
      }
      const res = await fetch(`/api/settings-pools/${meta.path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), url: url.trim() }),
      });
      if (!res.ok) return handleError(res, "添加失败");
      setName("");
      setUrl("");
      toast.success(`已添加${meta.kindLabel}：${name.trim()}`);
    }
    await load();
  }

  async function submitEdit(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    if (isFlags) {
      if (!edit.value.trim()) return toast.error("flag 值不能为空");
      if (/\s/.test(edit.value)) return toast.error("flag 值不能包含空白字符");
    } else {
      if (!edit.name.trim()) return toast.error(`${meta.kindLabel}名称不能为空`);
      if (!edit.url.trim()) return toast.error(`${meta.kindLabel}地址不能为空`);
      if (!isHttpUrl(edit.url.trim())) {
        return toast.error(`${meta.kindLabel}地址必须是 http(s):// 开头的 URL`);
      }
    }
    setBusy(true);
    try {
      const body = isFlags
        ? { value: edit.value.trim() }
        : { name: edit.name.trim(), url: edit.url.trim() };
      const res = await fetch(`/api/settings-pools/${meta.path}/${edit.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) return handleError(res, "保存失败");
      toast.success("已保存");
      setEdit(null);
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
      toast.success("已删除");
      setDeleting(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner text={`加载${meta.title}…`} />;

  return (
    <>
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>
            {meta.title}（{items.length}）
          </CardTitle>
          <CardDescription>{meta.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <form
            onSubmit={(e) => void add(e)}
            className={isFlags ? "flex gap-2" : "flex flex-col gap-2"}
          >
            {isFlags ? (
              <Input
                id="flag-new-value"
                aria-label="新增 flag"
                placeholder="新 flag 值，如 youku"
                value={flagValue}
                onChange={(e) => setFlagValue(e.target.value)}
              />
            ) : (
              <>
                <Input
                  id="pool-new-name"
                  aria-label={meta.nameLabel}
                  placeholder={`${meta.kindLabel}名称，如 ${kind === "wallpapers" ? "客厅默认" : "社区 jar"}`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <div className="flex gap-2">
                  <Input
                    id="pool-new-url"
                    aria-label={meta.urlLabel}
                    placeholder={`https://…/${kind === "wallpapers" ? "wallpaper.jpg" : "spider.jar"}`}
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                  />
                  <Button type="submit" size="sm" className="shrink-0">
                    <Plus />
                    添加
                  </Button>
                </div>
              </>
            )}
            {isFlags && (
              <Button type="submit" size="sm" className="shrink-0">
                <Plus />
                添加
              </Button>
            )}
          </form>
          {items.length === 0 ? (
            <p className="rounded-base border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              {meta.emptyHint}
            </p>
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
                    setEdit({
                      id: item.id,
                      value: "value" in item ? item.value : "",
                      name: "name" in item ? item.name : "",
                      url: "url" in item ? item.url : "",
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

      {/* 编辑弹窗 */}
      <Dialog open={edit !== null} onOpenChange={(open) => !open && setEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑{meta.kindLabel}</DialogTitle>
          </DialogHeader>
          {edit && (
            <form onSubmit={(e) => void submitEdit(e)} className="flex flex-col gap-4">
              {isFlags ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pool-edit-value">flag 值</Label>
                  <Input
                    id="pool-edit-value"
                    value={edit.value}
                    onChange={(e) => setEdit({ ...edit, value: e.target.value })}
                  />
                  <p className="text-xs text-subtle">改名后，引用该 flag 的方案输出会自动使用新值。</p>
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pool-edit-name">{meta.kindLabel}名称</Label>
                    <Input
                      id="pool-edit-name"
                      value={edit.name}
                      onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pool-edit-url">{meta.kindLabel}地址</Label>
                    <Input
                      id="pool-edit-url"
                      value={edit.url}
                      onChange={(e) => setEdit({ ...edit, url: e.target.value })}
                    />
                  </div>
                </>
              )}
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setEdit(null)}>
                  取消
                </Button>
                <Button type="submit" disabled={busy}>
                  保存
                </Button>
              </DialogFooter>
            </form>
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
