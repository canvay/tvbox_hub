import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Braces, Copy, Lock, Plus, Trash2 } from "lucide-react";
import JSONView from "@uiw/react-json-view";
import { lightTheme } from "@uiw/react-json-view/light";
import type { Parse, Site, TvboxRepoConfig } from "@tvbox-hub/shared";
import { validateProfileSlug } from "@tvbox-hub/shared";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface ProfileListItem {
  id: number;
  name: string;
  slug: string;
  wallpaperId: number | null;
  spiderId: number | null;
}

interface PoolOptions {
  flagValues: string[];
  wallpapers: Array<{ id: number; name: string; url: string }>;
  spiderJars: Array<{ id: number; name: string; url: string }>;
}

interface SiteGroupLite {
  id: number;
  name: string;
  siteCount: number;
}

interface LiveGroupLite {
  id: number;
  name: string;
  channels: Array<{ id: number; name: string; urls: string[] }>;
}

/** 成员勾选区的分组展示单元 */
interface MemberGroup {
  key: string;
  label: string;
  items: Array<{ id: number; name: string; sub?: string }>;
}

const EMPTY_MEMBERS = {
  siteIds: new Set<number>(),
  channelIds: new Set<number>(),
  parseIds: new Set<number>(),
};

/* ---------------- 成员勾选区 ---------------- */

function MemberGroupBlock({
  group,
  selected,
  onToggleItem,
  onToggleGroup,
}: {
  group: MemberGroup;
  selected: Set<number>;
  onToggleItem: (id: number, checked: boolean) => void;
  onToggleGroup: (ids: number[], checked: boolean) => void;
}) {
  const ids = group.items.map((i) => i.id);
  const selectedCount = ids.filter((id) => selected.has(id)).length;
  const allChecked = selectedCount === ids.length;
  const indeterminate = selectedCount > 0 && !allChecked;
  return (
    <div className="rounded-base border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-1.5">
        <Checkbox
          checked={allChecked ? true : indeterminate ? "indeterminate" : false}
          onCheckedChange={(checked) => onToggleGroup(ids, checked === true)}
          aria-label={`全选分组：${group.label}`}
        />
        <span className="text-sm font-medium">{group.label}</span>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
          {selectedCount}/{ids.length}
        </span>
      </div>
      <ul className="divide-y divide-border">
        {group.items.map((item) => (
          <li key={item.id} className="flex items-center gap-2.5 px-3 py-1.5">
            <Checkbox
              id={`member-${item.id}`}
              checked={selected.has(item.id)}
              onCheckedChange={(checked) => onToggleItem(item.id, checked === true)}
              aria-label={`选择 ${item.name}`}
            />
            <Label htmlFor={`member-${item.id}`} className="cursor-pointer min-w-0">
              <span className="font-medium">{item.name}</span>
              {item.sub && (
                <span className="ml-2 truncate font-mono text-xs text-subtle">{item.sub}</span>
              )}
            </Label>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- 页面 ---------------- */

export default function Profiles() {
  const [profiles, setProfiles] = useState<ProfileListItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [siteGroups, setSiteGroups] = useState<SiteGroupLite[]>([]);
  const [liveGroups, setLiveGroups] = useState<LiveGroupLite[]>([]);
  const [parses, setParses] = useState<Parse[]>([]);
  const [pool, setPool] = useState<PoolOptions>({ flagValues: [], wallpapers: [], spiderJars: [] });
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [members, setMembers] = useState(EMPTY_MEMBERS);
  const [flagValues, setFlagValues] = useState<string[]>([]);
  const [wallpaperId, setWallpaperId] = useState<string>("none");
  const [spiderId, setSpiderId] = useState<string>("none");
  const [saving, setSaving] = useState(false);

  /* 新建弹窗 */
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  /* 删除确认 */
  const [deleteTarget, setDeleteTarget] = useState<ProfileListItem | null>(null);

  /* JSON 查看弹窗（票 24：原配置预览页并入此处） */
  const [jsonTarget, setJsonTarget] = useState<ProfileListItem | null>(null);
  const [jsonConfig, setJsonConfig] = useState<TvboxRepoConfig | null>(null);
  const [jsonLoading, setJsonLoading] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);

  const current = profiles.find((p) => p.id === selectedId) ?? null;
  const isDefault = current?.slug === "default";

  /** 输出地址（默认方案固定地址，自定义方案按 slug） */
  const outputUrls = useMemo(() => {
    if (!current) return null;
    const origin = window.location.origin;
    if (current.slug === "default") {
      return {
        json: `${origin}/api/config/repo.json`,
        txt: `${origin}/api/config/live.txt`,
      };
    }
    return {
      json: `${origin}/api/config/p/${current.slug}.json`,
      txt: `${origin}/api/config/p/${current.slug}.txt`,
    };
  }, [current]);

  const loadProfiles = useCallback(async (preferId?: number) => {
    const res = await fetch("/api/profiles");
    if (!res.ok) return;
    const body = (await res.json()) as { items: ProfileListItem[] };
    setProfiles(body.items);
    setSelectedId((prev) => {
      const target = preferId ?? prev;
      if (target !== null && body.items.some((p) => p.id === target)) return target;
      return body.items[0]?.id ?? null;
    });
  }, []);

  const loadPool = useCallback(async () => {
    const res = await fetch("/api/profiles/pool-options");
    if (res.ok) setPool((await res.json()) as PoolOptions);
  }, []);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      await Promise.all([
        loadProfiles(),
        loadPool(),
        void fetch("/api/sites")
          .then((r) => r.json() as Promise<{ items: Site[] }>)
          .then((b) => setSites(b.items)),
        void fetch("/api/site-groups")
          .then((r) => r.json() as Promise<{ items: SiteGroupLite[] }>)
          .then((b) => setSiteGroups(b.items)),
        void fetch("/api/lives")
          .then((r) => r.json() as Promise<{ items: LiveGroupLite[] }>)
          .then((b) => setLiveGroups(b.items)),
        void fetch("/api/parses")
          .then((r) => r.json() as Promise<{ items: Parse[] }>)
          .then((b) => setParses(b.items)),
      ]);
      setLoading(false);
    })();
  }, [loadProfiles, loadPool]);

  /* 选中方案变化：拉取成员集合回填编辑区 */
  useEffect(() => {
    if (selectedId === null) return;
    void (async () => {
      const res = await fetch(`/api/profiles/${selectedId}/members`);
      if (!res.ok) return;
      const body = (await res.json()) as {
        siteIds: number[];
        channelIds: number[];
        parseIds: number[];
        flagValues: string[];
      };
      setMembers({
        siteIds: new Set(body.siteIds),
        channelIds: new Set(body.channelIds),
        parseIds: new Set(body.parseIds),
      });
      setFlagValues(body.flagValues);
      setName(profiles.find((p) => p.id === selectedId)?.name ?? "");
      setWallpaperId(String(profiles.find((p) => p.id === selectedId)?.wallpaperId ?? "none"));
      setSpiderId(String(profiles.find((p) => p.id === selectedId)?.spiderId ?? "none"));
    })();
    // profiles 变化时仅重算回填值，避免循环拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  /* ---------------- 成员勾选 ---------------- */

  function toggleItem(set: Set<number>, id: number, checked: boolean): Set<number> {
    const next = new Set(set);
    if (checked) next.add(id);
    else next.delete(id);
    return next;
  }

  function toggleGroup(set: Set<number>, ids: number[], checked: boolean): Set<number> {
    const next = new Set(set);
    for (const id of ids) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    return next;
  }

  /** 站点按分组展示：有 groupId 的进组，未分组独立区块 */
  const siteGroupsView: MemberGroup[] = useMemo(() => {
    const byGroup = new Map<number, Site[]>();
    const ungrouped: Site[] = [];
    for (const s of sites) {
      if (s.groupId !== null) {
        const list = byGroup.get(s.groupId) ?? [];
        list.push(s);
        byGroup.set(s.groupId, list);
      } else {
        ungrouped.push(s);
      }
    }
    const groups: MemberGroup[] = [];
    for (const [groupId, list] of byGroup) {
      groups.push({
        key: `site-group-${groupId}`,
        label: siteGroups.find((g) => g.id === groupId)?.name ?? `分组 #${groupId}`,
        items: list.map((s) => ({ id: s.id, name: s.name, sub: s.url })),
      });
    }
    if (ungrouped.length) {
      groups.push({
        key: "site-ungrouped",
        label: "未分组站点",
        items: ungrouped.map((s) => ({ id: s.id, name: s.name, sub: s.url })),
      });
    }
    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sites, siteGroups, profiles]);

  /** 直播频道全部有分组，按分组展示 */
  const channelGroupsView: MemberGroup[] = useMemo(
    () =>
      liveGroups.map((g) => ({
        key: `live-group-${g.id}`,
        label: g.name,
        items: g.channels.map((ch) => ({ id: ch.id, name: ch.name, sub: ch.urls[0] })),
      })),
    [liveGroups],
  );

  const parseGroupView: MemberGroup = useMemo(
    () => ({
      key: "parses",
      label: "全部解析器",
      items: parses.map((p) => ({ id: p.id, name: p.name, sub: p.url })),
    }),
    [parses],
  );

  /* ---------------- 保存 ---------------- */

  async function handleSave() {
    if (!current) return;
    if (!name.trim()) {
      toast.error("方案名称不能为空");
      return;
    }
    setSaving(true);
    try {
      const settingsRes = await fetch(`/api/profiles/${current.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          flagValues,
          wallpaperId: wallpaperId === "none" ? null : Number(wallpaperId),
          spiderId: spiderId === "none" ? null : Number(spiderId),
        }),
      });
      if (!settingsRes.ok) {
        const body = (await settingsRes.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "保存失败");
        return;
      }
      const membersRes = await fetch(`/api/profiles/${current.id}/members`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteIds: [...members.siteIds],
          channelIds: [...members.channelIds],
          parseIds: [...members.parseIds],
        }),
      });
      if (!membersRes.ok) {
        const body = (await membersRes.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "保存失败");
        return;
      }
      toast.success("方案已保存");
      await loadProfiles(current.id);
    } finally {
      setSaving(false);
    }
  }

  /* ---------------- 新建 / 删除 ---------------- */

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const slugError = validateProfileSlug(newSlug.trim());
    if (!newName.trim()) {
      setCreateError("方案名称不能为空");
      return;
    }
    if (slugError) {
      setCreateError(slugError);
      return;
    }
    const res = await fetch("/api/profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), slug: newSlug.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      id?: number;
      error?: string;
    };
    if (!res.ok) {
      setCreateError(body.error ?? "创建失败");
      return;
    }
    toast.success("方案已创建，勾选成员后保存即可生效");
    setCreateOpen(false);
    setNewName("");
    setNewSlug("");
    setCreateError(null);
    await loadProfiles(body.id);
  }

  /* ---------------- JSON 查看（弹窗） ---------------- */

  /** 打开弹窗并按方案 slug 拉取输出 JSON */
  async function openJson(profile: ProfileListItem) {
    setJsonTarget(profile);
    setJsonConfig(null);
    setJsonError(null);
    setJsonLoading(true);
    try {
      const path =
        profile.slug === "default" ? "/api/config/repo.json" : `/api/config/p/${profile.slug}.json`;
      const res = await fetch(path);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setJsonConfig((await res.json()) as TvboxRepoConfig);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : String(err));
    } finally {
      setJsonLoading(false);
    }
  }

  /** 弹窗内展示的输出地址（默认方案固定地址，自定义按 slug） */
  const jsonUrl =
    jsonTarget &&
    (jsonTarget.slug === "default"
      ? `${window.location.origin}/api/config/repo.json`
      : `${window.location.origin}/api/config/p/${jsonTarget.slug}.json`);

  async function handleDelete(profile: ProfileListItem) {    const res = await fetch(`/api/profiles/${profile.id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(body.error ?? "删除失败");
      return;
    }
    toast.success("方案已删除");
    await loadProfiles();
  }

  if (loading) return <Spinner text="加载方案数据…" />;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,4fr)]">
      {/* 左：方案列表 */}
      <Card className="self-start">
        <CardHeader>
          <CardTitle>方案列表</CardTitle>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus />
            新建方案
          </Button>
        </CardHeader>
        <CardContent>
          {profiles.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">还没有方案</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {profiles.map((p) => (
                <li
                  key={p.id}
                  className={cn(
                    "group flex cursor-pointer items-center justify-between gap-2 rounded-base px-3 py-2 hover:bg-muted",
                    p.id === selectedId && "bg-accent",
                  )}
                  onClick={() => setSelectedId(p.id)}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium">
                      {p.name}
                      {p.slug === "default" && <Lock className="size-3.5 text-subtle" />}
                    </div>
                    <div className="font-mono text-xs text-subtle">
                      {p.slug === "default" ? "/api/config/repo.json" : `/api/config/p/${p.slug}.json`}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`查看 ${p.name} 的配置 JSON`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void openJson(p);
                      }}
                    >
                      <Braces />
                      查看 JSON
                    </Button>
                    {p.slug !== "default" && (
                      <Button
                        variant="link-danger"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(p);
                        }}
                      >
                        <Trash2 />
                        删除
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* 右：方案编辑器 */}
      {current ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              编辑方案：{current.name}
              {isDefault && <Badge variant="outline">默认方案 · 地址固定</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {/* 基本信息 + 输出地址 */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="profile-name">方案名称</Label>
                <Input
                  id="profile-name"
                  value={name}
                  maxLength={50}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>输出地址（复制填入 TVBox）</Label>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-base bg-muted px-2.5 py-1.5 font-mono text-xs">
                    {outputUrls?.json}
                  </code>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="shrink-0"
                    onClick={() => {
                      void navigator.clipboard.writeText(outputUrls?.json ?? "");
                      toast.success("配置地址已复制");
                    }}
                  >
                    <Copy />
                    复制
                  </Button>
                </div>
              </div>
            </div>

            {/* 设置项搭配 */}
            <section className="flex flex-col gap-2.5">
              <h3 className="text-sm font-semibold text-muted-foreground">设置项搭配</h3>
              <div className="flex flex-col gap-2">
                <Label className="text-xs text-muted-foreground">flags（可多选）</Label>
                {pool.flagValues.length === 0 ? (
                  <p className="text-xs text-subtle">flags 池为空——先到「Flags」页维护</p>
                ) : (
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {pool.flagValues.map((v) => (
                      <span key={v} className="flex items-center gap-2">
                        <Checkbox
                          id={`flag-${v}`}
                          checked={flagValues.includes(v)}
                          onCheckedChange={(checked) =>
                            setFlagValues((prev) =>
                              checked === true ? [...prev, v] : prev.filter((f) => f !== v),
                            )
                          }
                        />
                        <Label htmlFor={`flag-${v}`} className="cursor-pointer font-mono text-sm">
                          {v}
                        </Label>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="profile-wallpaper">壁纸（单选，可不设）</Label>
                  <Select value={wallpaperId} onValueChange={setWallpaperId}>
                    <SelectTrigger id="profile-wallpaper">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">不设置</SelectItem>
                      {pool.wallpapers.map((w) => (
                        <SelectItem key={w.id} value={String(w.id)}>
                          {w.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="profile-spider">Spider jar（单选，可不设）</Label>
                  <Select value={spiderId} onValueChange={setSpiderId}>
                    <SelectTrigger id="profile-spider">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">不设置</SelectItem>
                      {pool.spiderJars.map((j) => (
                        <SelectItem key={j.id} value={String(j.id)}>
                          {j.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </section>

            {/* 成员勾选区 */}
            <section className="flex flex-col gap-2.5">
              <h3 className="text-sm font-semibold text-muted-foreground">
                站点成员（按组批量勾选）
              </h3>
              {siteGroupsView.length === 0 ? (
                <p className="text-xs text-subtle">还没有站点——先到「站点」添加</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {siteGroupsView.map((g) => (
                    <MemberGroupBlock
                      key={g.key}
                      group={g}
                      selected={members.siteIds}
                      onToggleItem={(id, checked) =>
                        setMembers((m) => ({ ...m, siteIds: toggleItem(m.siteIds, id, checked) }))
                      }
                      onToggleGroup={(ids, checked) =>
                        setMembers((m) => ({ ...m, siteIds: toggleGroup(m.siteIds, ids, checked) }))
                      }
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-2.5">
              <h3 className="text-sm font-semibold text-muted-foreground">
                直播频道成员（按分组勾选，分组随频道自动输出）
              </h3>
              {channelGroupsView.length === 0 ? (
                <p className="text-xs text-subtle">还没有直播频道——先到「直播」添加</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {channelGroupsView.map((g) => (
                    <MemberGroupBlock
                      key={g.key}
                      group={g}
                      selected={members.channelIds}
                      onToggleItem={(id, checked) =>
                        setMembers((m) => ({ ...m, channelIds: toggleItem(m.channelIds, id, checked) }))
                      }
                      onToggleGroup={(ids, checked) =>
                        setMembers((m) => ({ ...m, channelIds: toggleGroup(m.channelIds, ids, checked) }))
                      }
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-2.5">
              <h3 className="text-sm font-semibold text-muted-foreground">解析器成员</h3>
              {parseGroupView.items.length === 0 ? (
                <p className="text-xs text-subtle">还没有解析器——先到「解析」添加</p>
              ) : (
                <MemberGroupBlock
                  group={parseGroupView}
                  selected={members.parseIds}
                  onToggleItem={(id, checked) =>
                    setMembers((m) => ({ ...m, parseIds: toggleItem(m.parseIds, id, checked) }))
                  }
                  onToggleGroup={(ids, checked) =>
                    setMembers((m) => ({ ...m, parseIds: toggleGroup(m.parseIds, ids, checked) }))
                  }
                />
              )}
            </section>

            <div className="flex justify-end">
              <Button disabled={saving} onClick={() => void handleSave()}>
                保存方案
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-16 text-center text-sm text-muted-foreground">
            选择左侧方案，或新建一个方案开始组合
          </CardContent>
        </Card>
      )}

      {/* JSON 查看弹窗（原配置预览页的能力：地址 + 复制 + 只读 JSON） */}
      <Dialog open={jsonTarget !== null} onOpenChange={(open) => !open && setJsonTarget(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              配置 JSON：{jsonTarget?.name}
              {jsonTarget?.slug === "default" && "（默认方案）"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-base bg-muted px-2.5 py-1.5 font-mono text-xs">
                {jsonUrl}
              </code>
              <Button
                variant="secondary"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  void navigator.clipboard.writeText(jsonUrl ?? "");
                  toast.success("配置地址已复制，粘贴到 TVBox 配置即可");
                }}
              >
                <Copy />
                复制
              </Button>
            </div>
            {jsonLoading && <Spinner text="正在读取输出…" />}
            {jsonError && <p className="text-xs text-danger">加载失败：{jsonError}</p>}
            {jsonConfig && (
              <>
                <p className="text-xs text-muted-foreground">
                  当前 {jsonConfig.sites.length} 个站点、{jsonConfig.lives.length} 个直播组、
                  {jsonConfig.parses.length} 个解析器
                </p>
                {/* JSON 树查看器：默认全展开（家庭库规模小），点击箭头可折叠 */}
                <div
                  data-testid="config-json"
                  className="max-h-[24rem] overflow-auto rounded-base bg-muted p-4 text-xs"
                >
                  <JSONView
                    value={jsonConfig}
                    displayDataTypes={false}
                    shortenTextAfterLength={80}
                    style={{ ...lightTheme, backgroundColor: "transparent", fontSize: 12 }}
                  />
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 新建弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建方案</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-new-name">方案名称</Label>
              <Input
                id="profile-new-name"
                placeholder="如：客厅电视"
                maxLength={50}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-new-slug">slug（输出地址名，创建后不可改）</Label>
              <Input
                id="profile-new-slug"
                placeholder="如：living-room（小写字母/数字/连字符）"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
              />
              <p className="text-xs text-subtle">
                创建后配置地址为 /api/config/p/&lt;slug&gt;.json；repo、live 为保留字
              </p>
            </div>
            {createError && <p className="text-xs text-danger">{createError}</p>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                取消
              </Button>
              <Button type="submit">创建</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该方案？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后「{deleteTarget?.name}」的成员关系一并清除，其配置地址立即失效。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete(deleteTarget!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
