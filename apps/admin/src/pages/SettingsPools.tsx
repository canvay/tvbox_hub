import { useCallback, useEffect, useState, type FormEvent } from "react";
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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

type PoolKind = "flags" | "wallpapers" | "spider-jars";

/** 编辑弹窗的草稿（flags 只用 value，其余用 name/url） */
interface EditDraft {
  kind: PoolKind;
  id: number;
  value: string;
  name: string;
  url: string;
}

interface DeleteTarget {
  kind: PoolKind;
  id: number;
  label: string;
  profiles: PoolReference[];
}

const EMPTY_POOLS: SettingsPoolsResponse = { flags: [], wallpapers: [], spiderJars: [] };

const POOL_PATH: Record<PoolKind, string> = {
  flags: "flags",
  wallpapers: "wallpapers",
  "spider-jars": "spider-jars",
};

const KIND_LABELS: Record<PoolKind, string> = {
  flags: "flag",
  wallpapers: "壁纸",
  "spider-jars": "Spider",
};

/** 删除确认文案（按池类型说明引用条目的去向） */
const DELETE_HINTS: Record<PoolKind, string> = {
  flags: "删除后，引用它的方案将不再包含该 flag。",
  wallpapers: "删除后，引用它的方案壁纸将回退为「不设置」。",
  "spider-jars": "删除后，引用它的方案 spider 将回退为空。",
};

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function refsText(profiles: PoolReference[]): string {
  if (profiles.length === 0) return "未被方案引用";
  return `被以下方案引用：${profiles.map((p) => p.name).join("、")}`;
}

/** 条目行：主信息 + 引用提示 + 编辑/删除 */
function PoolRow({
  label,
  sub,
  mono,
  profiles,
  editLabel,
  onEdit,
  onDelete,
}: {
  label: string;
  sub?: string;
  mono?: boolean;
  profiles: PoolReference[];
  editLabel: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="flex items-start gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className={mono ? "font-mono text-sm" : "text-sm font-medium"}>{label}</div>
        {sub && <div className="truncate font-mono text-xs text-subtle">{sub}</div>}
        <div className="mt-0.5 text-xs text-muted-foreground">{refsText(profiles)}</div>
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

export default function SettingsPools() {
  const [pools, setPools] = useState<SettingsPoolsResponse>(EMPTY_POOLS);
  const [loading, setLoading] = useState(true);

  /* 新增表单 */
  const [flagValue, setFlagValue] = useState("");
  const [wpName, setWpName] = useState("");
  const [wpUrl, setWpUrl] = useState("");
  const [jarName, setJarName] = useState("");
  const [jarUrl, setJarUrl] = useState("");

  /* 编辑 / 删除 */
  const [edit, setEdit] = useState<EditDraft | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings-pools");
    if (res.ok) setPools((await res.json()) as SettingsPoolsResponse);
  }, []);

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

  /* ---------------- 新增 ---------------- */

  async function addFlag(e: FormEvent) {
    e.preventDefault();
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
    await load();
  }

  async function addNamed(kind: "wallpapers" | "spider-jars", name: string, url: string, reset: () => void) {
    const labels = kind === "wallpapers" ? { name: "壁纸", url: "壁纸地址" } : { name: "Spider 名称", url: "Spider 地址" };
    if (!name.trim()) return toast.error(`${labels.name}不能为空`);
    if (!url.trim()) return toast.error(`${labels.url}不能为空`);
    if (!isHttpUrl(url.trim())) return toast.error(`${labels.url}必须是 http(s):// 开头的 URL`);
    const res = await fetch(`/api/settings-pools/${POOL_PATH[kind]}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), url: url.trim() }),
    });
    if (!res.ok) return handleError(res, "添加失败");
    reset();
    toast.success(`已添加${labels.name}：${name.trim()}`);
    await load();
  }

  /* ---------------- 编辑 ---------------- */

  async function submitEdit(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    if (edit.kind === "flags") {
      if (!edit.value.trim()) return toast.error("flag 值不能为空");
      if (/\s/.test(edit.value)) return toast.error("flag 值不能包含空白字符");
    } else {
      const isWp = edit.kind === "wallpapers";
      if (!edit.name.trim()) return toast.error(isWp ? "壁纸名称不能为空" : "Spider 名称不能为空");
      if (!edit.url.trim()) return toast.error(isWp ? "壁纸地址不能为空" : "Spider 地址不能为空");
      if (!isHttpUrl(edit.url.trim())) {
        return toast.error(isWp ? "壁纸地址必须是 http(s):// 开头的 URL" : "Spider 地址必须是 http(s):// 开头的 URL");
      }
    }
    setBusy(true);
    try {
      const body =
        edit.kind === "flags"
          ? { value: edit.value.trim() }
          : { name: edit.name.trim(), url: edit.url.trim() };
      const res = await fetch(`/api/settings-pools/${POOL_PATH[edit.kind]}/${edit.id}`, {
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

  /* ---------------- 删除 ---------------- */

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/settings-pools/${POOL_PATH[deleting.kind]}/${deleting.id}`, {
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

  function openDelete(kind: PoolKind, id: number, label: string, profiles: PoolReference[]) {
    setDeleting({ kind, id, label, profiles });
  }

  if (loading) return <Spinner text="加载设置项池…" />;

  const flagCount = pools.flags.length;
  const wpCount = pools.wallpapers.length;
  const jarCount = pools.spiderJars.length;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {/* flags 池 */}
      <Card>
        <CardHeader>
          <CardTitle>flags 池（{flagCount}）</CardTitle>
          <CardDescription>方案可多选；值全局唯一，改名后引用方案自动跟随。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <form onSubmit={(e) => void addFlag(e)} className="flex gap-2">
            <Input
              id="flag-new-value"
              aria-label="新增 flag"
              placeholder="新 flag 值，如 youku"
              value={flagValue}
              onChange={(e) => setFlagValue(e.target.value)}
            />
            <Button type="submit" size="sm" className="shrink-0">
              <Plus />
              添加
            </Button>
          </form>
          {pools.flags.length === 0 ? (
            <p className="rounded-base border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              还没有 flag，添加一个后方案编辑器即可勾选
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-base border border-border">
              {pools.flags.map((f: FlagPoolItem) => (
                <PoolRow
                  key={f.id}
                  label={f.value}
                  mono
                  profiles={f.profiles}
                  editLabel={`flag ${f.value}`}
                  onEdit={() => setEdit({ kind: "flags", id: f.id, value: f.value, name: "", url: "" })}
                  onDelete={() => openDelete("flags", f.id, f.value, f.profiles)}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* 壁纸池 */}
      <Card>
        <CardHeader>
          <CardTitle>壁纸池（{wpCount}）</CardTitle>
          <CardDescription>每个方案最多选一张；删除被引用的壁纸会让方案回退为不设置。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addNamed("wallpapers", wpName, wpUrl, () => {
                setWpName("");
                setWpUrl("");
              });
            }}
            className="flex flex-col gap-2"
          >
            <Input
              id="wp-new-name"
              aria-label="壁纸名称"
              placeholder="壁纸名称，如 客厅默认"
              value={wpName}
              onChange={(e) => setWpName(e.target.value)}
            />
            <div className="flex gap-2">
              <Input
                id="wp-new-url"
                aria-label="壁纸地址"
                placeholder="https://…/wallpaper.jpg"
                value={wpUrl}
                onChange={(e) => setWpUrl(e.target.value)}
              />
              <Button type="submit" size="sm" className="shrink-0">
                <Plus />
                添加
              </Button>
            </div>
          </form>
          {pools.wallpapers.length === 0 ? (
            <p className="rounded-base border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              还没有壁纸
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-base border border-border">
              {pools.wallpapers.map((w: WallpaperPoolItem) => (
                <PoolRow
                  key={w.id}
                  label={w.name}
                  sub={w.url}
                  profiles={w.profiles}
                  editLabel={`壁纸 ${w.name}`}
                  onEdit={() => setEdit({ kind: "wallpapers", id: w.id, value: "", name: w.name, url: w.url })}
                  onDelete={() => openDelete("wallpapers", w.id, w.name, w.profiles)}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* spider jar 池 */}
      <Card>
        <CardHeader>
          <CardTitle>Spider jar 池（{jarCount}）</CardTitle>
          <CardDescription>每个方案最多选一个；地址可带 md5 后缀约定。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addNamed("spider-jars", jarName, jarUrl, () => {
                setJarName("");
                setJarUrl("");
              });
            }}
            className="flex flex-col gap-2"
          >
            <Input
              id="jar-new-name"
              aria-label="Spider 名称"
              placeholder="Spider 名称，如 社区 jar"
              value={jarName}
              onChange={(e) => setJarName(e.target.value)}
            />
            <div className="flex gap-2">
              <Input
                id="jar-new-url"
                aria-label="Spider 地址"
                placeholder="https://…/spider.jar"
                value={jarUrl}
                onChange={(e) => setJarUrl(e.target.value)}
              />
              <Button type="submit" size="sm" className="shrink-0">
                <Plus />
                添加
              </Button>
            </div>
          </form>
          {pools.spiderJars.length === 0 ? (
            <p className="rounded-base border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              还没有 spider jar
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-base border border-border">
              {pools.spiderJars.map((j: SpiderJarPoolItem) => (
                <PoolRow
                  key={j.id}
                  label={j.name}
                  sub={j.url}
                  profiles={j.profiles}
                  editLabel={`Spider ${j.name}`}
                  onEdit={() => setEdit({ kind: "spider-jars", id: j.id, value: "", name: j.name, url: j.url })}
                  onDelete={() => openDelete("spider-jars", j.id, j.name, j.profiles)}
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
            <DialogTitle>编辑{KIND_LABELS[edit?.kind ?? "flags"]}</DialogTitle>
          </DialogHeader>
          {edit && (
            <form onSubmit={(e) => void submitEdit(e)} className="flex flex-col gap-4">
              {edit.kind === "flags" ? (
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
                    <Label htmlFor="pool-edit-name">
                      {edit.kind === "wallpapers" ? "壁纸名称" : "Spider 名称"}
                    </Label>
                    <Input
                      id="pool-edit-name"
                      value={edit.name}
                      onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pool-edit-url">
                      {edit.kind === "wallpapers" ? "壁纸地址" : "Spider 地址"}
                    </Label>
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
              {deleting && DELETE_HINTS[deleting.kind]}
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
    </div>
  );
}
