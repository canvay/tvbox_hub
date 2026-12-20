import { PageShell } from "@/components/layout/page-shell";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ConfirmDialog, JsonViewThemed, notify, StateEmpty } from "@/components/common";
import { ArrowLeft, Copy, GripVertical, Layers, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import type {
  LiveLine,
  LiveSubscription,
  Parse,
  ProfileLiveMember,
  ResourceSite,
  Site,
  SpiderType,
  TvboxRepoConfig,
} from "@tvbox-hub/shared";
import { JAR_LINK_SYMBOL, validateProfileSlug } from "@tvbox-hub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { ExternalLink } from "@/components/external-link";
import { TypeTreeFilter } from "@/components/type-tree-filter";
import { SortableRows, reorder } from "@/components/sortable-list";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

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
  subscriptions: LiveSubscription[];
}

interface LiveGroupLite {
  id: number;
  name: string;
  channels: Array<{ id: number; name: string; urls: LiveLine[] }>;
}

interface ExternalLiveSourceLite {
  id: number;
  name: string;
  url: string;
}

const LIVE_MEMBER_KIND_LABELS: Record<ProfileLiveMember["kind"], string> = {
  group: "频道组",
  external: "外部直播源",
  subscription: "直播方案",
};

/** 添加弹窗里的候选项：value 统一用字符串，数值 id 在父层回填时再转数 */
interface AddOption {
  value: string;
  label: string;
  sub?: string;
}

/** 只读/编辑行共用的展示项 */
interface ViewItem {
  key: string;
  label: string;
  sub?: string;
}

/** 方案成员的展示/播放覆盖草稿；空串 = 继承默认值 */
interface SiteOverrideDraft {
  searchable: string;
  quickSearch: string;
  filterable: string;
  hide: string;
  categories: string[];
  style: string;
  playerType: string;
  playerUrl: string;
  clickSelector: string;
}

type SiteOverrides = Record<number, SiteOverrideDraft>;

const EMPTY_OVERRIDE: SiteOverrideDraft = {
  searchable: "",
  quickSearch: "",
  filterable: "",
  hide: "",
  categories: [],
  style: "",
  playerType: "",
  playerUrl: "",
  clickSelector: "",
};

const INHERIT = "__inherit__";

const SWITCH_OVERRIDE_LABELS = {
  searchable: "参与全局搜索",
  quickSearch: "支持快速搜索",
  filterable: "支持分类筛选",
  hide: "多站点列表中隐藏",
} as const;

const PLAYER_TYPE_OPTIONS = [
  { value: "-1", label: "跟随全局默认 (-1)" },
  { value: "0", label: "系统播放器 (0)" },
  { value: "1", label: "IJK (1)" },
  { value: "2", label: "Exo (2)" },
  { value: "10", label: "MXPlayer (10)" },
];

type StyleType = "rect" | "list";
const STYLE_NONE = "__none__";
const STYLE_TYPE_OPTIONS = [
  { value: "rect", label: "rect · 海报网格宫格" },
  { value: "list", label: "list · 单列列表" },
] as const;
const STYLE_RATIO_MIN = 0.1;
const STYLE_RATIO_DEFAULT = 0.75;

/** 展示风格编辑器草稿；type 为 STYLE_NONE 表示不设置（继承默认值） */
interface StyleDraft {
  type: StyleType | typeof STYLE_NONE;
  ratio: string;
}
const EMPTY_STYLE_DRAFT: StyleDraft = { type: STYLE_NONE, ratio: String(STYLE_RATIO_DEFAULT) };

/** 把 style JSON 字符串解析成结构化值；不符合约束（含历史纯文本）时按未设置处理。
 * rect/list 都带 ratio；历史值缺失或非法时回退到默认值，以便仍能加载编辑。 */
function parseStyle(raw: string): { type: StyleType; ratio: number } | null {
  if (!raw.trim()) return null;
  try {
    const v = JSON.parse(raw) as { type?: unknown; ratio?: unknown };
    if (!v || typeof v !== "object") return null;
    if (v.type !== "rect" && v.type !== "list") return null;
    const ratio =
      typeof v.ratio === "number" && Number.isFinite(v.ratio) && v.ratio >= STYLE_RATIO_MIN
        ? v.ratio
        : STYLE_RATIO_DEFAULT;
    return { type: v.type, ratio };
  } catch {
    /* 非 JSON（历史值）按未设置处理 */
  }
  return null;
}

/** 把编辑器草稿序列化为符合约定的 style JSON 字符串；rect/list 都写入 ratio */
function serializeStyle(draft: { type: StyleType; ratio: string }): string {
  const n = Number(draft.ratio);
  const ratio = Number.isFinite(n) && n >= STYLE_RATIO_MIN ? n : STYLE_RATIO_DEFAULT;
  return JSON.stringify({ type: draft.type, ratio });
}

/** 进入编辑时的基线快照，用于「取消」回滚草稿 */
interface SettingsDraft {
  name: string;
  flagValues: string[];
  wallpaperId: string;
  spiderId: string;
  members: {
    siteIds: Set<number>;
    parseIds: Set<number>;
    liveMembers: ProfileLiveMember[];
  };
  siteOverrides: SiteOverrides;
}

const EMPTY_MEMBERS = {
  siteIds: new Set<number>(),
  parseIds: new Set<number>(),
  liveMembers: [] as ProfileLiveMember[],
};

function cloneOverrides(source: SiteOverrides): SiteOverrides {
  return Object.fromEntries(Object.entries(source).map(([id, o]) => [id, { ...o }]));
}

/* ---------------- 通用小组件 ---------------- */

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-muted-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** 详情面板的四个分区标签页：编辑态与只读态共用 */
function ZoneTabs({
  value,
  onValueChange,
  children,
}: {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <Tabs value={value} onValueChange={onValueChange} className="flex-1">
      <TabsList>
        <TabsTrigger value="sites">影视站点</TabsTrigger>
        <TabsTrigger value="live">直播频道</TabsTrigger>
        <TabsTrigger value="parse">视频解析</TabsTrigger>
        <TabsTrigger value="system">外观与系统</TabsTrigger>
      </TabsList>
      {children}
    </Tabs>
  );
}

/** 站点设置（覆盖）弹窗内的功能分组：用 fieldset/legend 表达语义分组 */
function OverrideGroup({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-base border border-border p-3">
      <legend className="px-1 text-xs font-semibold text-muted-foreground">
        {title}
        {hint && <span className="ml-2 font-normal text-subtle">{hint}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

function ReadOnlyList({ items, empty }: { items: ViewItem[]; empty: string }) {
  if (items.length === 0) return <p className="text-xs text-subtle">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-base border border-border">
      {items.map((item) => (
        <li key={item.key} className="px-3 py-1.5 text-sm">
          <span className="font-medium">{item.label}</span>
          {item.sub && <span className="ml-2 font-mono text-xs text-subtle">{item.sub}</span>}
        </li>
      ))}
    </ul>
  );
}

type SiteReadonlyRow = {
  key: string;
  name: string;
  siteName?: string;
  url: string;
  /** Java 接口的所属 Jar 包展示文本 */
  jarLabel?: string;
  searchable: string;
  quickSearch: string;
  hide: string;
};

/** 开关覆盖项的只读展示：空串按默认值解析，1 = 是，0 = 否 */
function switchLabel(value: string | undefined, fallback: "0" | "1"): string {
  return (value || fallback) === "1" ? "是" : "否";
}

/** 只读态影视站点表格：名称 + 接口 + 全局搜索 + 快捷搜索 + 菜单隐藏 */
function SiteReadonlyTable({ rows }: { rows: SiteReadonlyRow[] }) {
  if (rows.length === 0) return <p className="text-xs text-subtle">未添加站点</p>;

  return (
    <div className="rounded-base border border-border">
      <Table className="table-auto">
        <TableHeader>
          <TableRow>
            <TableHead className="w-48">名称</TableHead>
            <TableHead className="max-w-0">接口</TableHead>
            <TableHead className="w-24">全局搜索</TableHead>
            <TableHead className="w-24">快捷搜索</TableHead>
            <TableHead className="w-24">菜单隐藏</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell className="w-48 truncate">
                <div className="font-medium">{row.name}</div>
                {row.siteName && (
                  <div className="text-xs text-muted-foreground">{row.siteName}</div>
                )}
              </TableCell>
              <TableCell className="max-w-0 truncate font-mono text-xs text-muted-foreground">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{row.url || "—"}</span>
                  {row.jarLabel && <span className="shrink-0 text-subtle">{row.jarLabel}</span>}
                </div>
              </TableCell>
              <TableCell className="w-24 text-xs text-muted-foreground">{row.searchable}</TableCell>
              <TableCell className="w-24 text-xs text-muted-foreground">
                {row.quickSearch}
              </TableCell>
              <TableCell className="w-24 text-xs text-muted-foreground">{row.hide}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

type LiveReadonlyRow = {
  key: string;
  name: string;
  kindLabel: string;
  address: string;
  href: string;
};

/** 只读态直播频道表格：名称 / 类型 / 地址，名称点击跳转对应详情 */
function LiveReadonlyTable({ rows }: { rows: LiveReadonlyRow[] }) {
  if (rows.length === 0) return <p className="text-xs text-subtle">未添加直播成员</p>;

  return (
    <div className="rounded-base border border-border">
      <Table className="table-auto">
        <TableHeader>
          <TableRow>
            <TableHead className="w-48">名称</TableHead>
            <TableHead className="w-28">类型</TableHead>
            <TableHead className="max-w-0">地址</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell className="w-48 truncate">
                <Button
                  variant="link"
                  className="h-auto p-0 font-medium"
                  onClick={() => {
                    window.location.hash = row.href;
                  }}
                >
                  {row.name}
                </Button>
              </TableCell>
              <TableCell className="w-28 text-xs text-muted-foreground">{row.kindLabel}</TableCell>
              <TableCell className="max-w-0 truncate font-mono text-xs text-muted-foreground">
                {row.address}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** 编辑态的分组勾选块：用于直播频道、解析器等扁平候选项 */
interface MemberGroup {
  key: string;
  label: string;
  items: Array<{ id: number; name: string; sub?: string }>;
  toggleLabel?: string;
}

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
  const allChecked = ids.length > 0 && selectedCount === ids.length;
  const indeterminate = selectedCount > 0 && !allChecked;
  return (
    <div className="rounded-base border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-1.5">
        <Checkbox
          checked={allChecked ? true : indeterminate ? "indeterminate" : false}
          onCheckedChange={(checked) => onToggleGroup(ids, checked === true)}
          aria-label={group.toggleLabel ?? `全选分组：${group.label}`}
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

/* ---------------- 搜索添加弹窗 ---------------- */

/**
 * 从选项库查找并添加。多选用于站点/直播/解析器/flags，单选用于壁纸/spider；
 * 已添加项会预勾选，单选置顶的「不设置」用于清除或替换。
 */
function AddOptionsDialog({
  open,
  onOpenChange,
  title,
  options,
  selected,
  multiple,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  options: AddOption[];
  selected: string[];
  multiple: boolean;
  onConfirm: (values: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<Set<string>>(() => new Set(selected));

  // 每次打开都以当前配置为初始勾选，不残留上次弹窗的选择
  useEffect(() => {
    if (open) {
      setQuery("");
      setPending(new Set(selected));
    }
    // selected 仅在打开瞬间作为初值读入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) => o.label.toLowerCase().includes(q) || (o.sub ?? "").toLowerCase().includes(q),
    );
  }, [options, query]);

  function toggle(value: string) {
    setPending((prev) => {
      const next = new Set(prev);
      if (!multiple) {
        next.clear();
        next.add(value);
        return next;
      }
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Input
            aria-label="搜索选项"
            data-testid="add-options-search"
            placeholder="搜索名称或地址…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul className="flex max-h-72 flex-col gap-0.5 overflow-auto rounded-base border border-border p-1.5">
            {filtered.length === 0 ? (
              <li className="py-6 text-center text-sm text-muted-foreground">没有匹配的选项</li>
            ) : (
              filtered.map((o) => {
                const checked = pending.has(o.value);
                return (
                  <li
                    key={o.value}
                    className="flex items-center gap-2.5 rounded-base px-2 py-1.5 hover:bg-muted"
                  >
                    <Checkbox
                      id={`add-option-${o.value}`}
                      data-testid={`add-option-${o.value}`}
                      checked={checked}
                      onCheckedChange={() => toggle(o.value)}
                      aria-label={`选择 ${o.label}`}
                    />
                    <Label
                      htmlFor={`add-option-${o.value}`}
                      className="flex min-w-0 flex-1 cursor-pointer flex-col"
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {o.label}
                        {selected.includes(o.value) && (
                          <Badge variant="outline" className="text-xs">
                            已添加
                          </Badge>
                        )}
                      </span>
                      {o.sub && (
                        <span className="truncate font-mono text-xs text-subtle">{o.sub}</span>
                      )}
                    </Label>
                  </li>
                );
              })
            )}
          </ul>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            data-testid="add-options-confirm"
            aria-label="确定添加"
            onClick={() => {
              onConfirm([...pending]);
              onOpenChange(false);
            }}
          >
            确定
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- 页面 ---------------- */

function ProfilesPage() {
  const [profiles, setProfiles] = useState<ProfileListItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  /** 真实站点：用于按站点分组与「加入默认接口」 */
  const [resourceSites, setResourceSites] = useState<ResourceSite[]>([]);
  /* 编辑态站点候选：筛选 + 分页（筛选结果可全选/反选，跨页保留勾选） */
  const [siteSearch, setSiteSearch] = useState("");
  const [siteTypes, setSiteTypes] = useState<number[]>([]);
  const [siteSpiderTypes, setSiteSpiderTypes] = useState<SpiderType[]>([]);
  const [sitePage, setSitePage] = useState(1);
  const [sitePageSize, setSitePageSize] = useState(20);
  /** 指针拖动中的来源 / 目标站点 id（null = 未拖动） */
  const [dragSiteId, setDragSiteId] = useState<number | null>(null);
  const [dropTargetId, setDropTargetId] = useState<number | null>(null);
  const [liveGroups, setLiveGroups] = useState<LiveGroupLite[]>([]);
  const [externalLiveSources, setExternalLiveSources] = useState<ExternalLiveSourceLite[]>([]);
  const [parses, setParses] = useState<Parse[]>([]);
  const [pool, setPool] = useState<PoolOptions>({
    flagValues: [],
    wallpapers: [],
    spiderJars: [],
    subscriptions: [],
  });
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [members, setMembers] = useState(EMPTY_MEMBERS);
  const [siteOverrides, setSiteOverrides] = useState<SiteOverrides>({});
  const [overrideTarget, setOverrideTarget] = useState<number | null>(null);
  const [overrideDraft, setOverrideDraft] = useState<SiteOverrideDraft>(EMPTY_OVERRIDE);
  const [overrideCategoryDraft, setOverrideCategoryDraft] = useState("");
  const [styleDraft, setStyleDraft] = useState<StyleDraft>(EMPTY_STYLE_DRAFT);
  const [flagValues, setFlagValues] = useState<string[]>([]);
  const [wallpaperId, setWallpaperId] = useState<string>("none");
  const [spiderId, setSpiderId] = useState<string>("none");
  /** 选中 Jar 包后展开的包内 Java 接口（来自 /spider-jars/:id/interfaces） */
  const [jarInterfaces, setJarInterfaces] = useState<
    Array<{ id: number; name: string; url: string; siteName: string | null }>
  >([]);
  const [saving, setSaving] = useState(false);

  /* 详情 / 原文 / 编辑模式；baseline 为进入编辑时的草稿快照 */
  const [mode, setMode] = useState<"view" | "content" | "edit">("view");
  const [baseline, setBaseline] = useState<SettingsDraft | null>(null);
  type AddTarget =
    | "flags"
    | "wallpapers"
    | "spiderJars"
    | "sites"
    | "liveGroups"
    | "externalLiveSources"
    | "subscriptions"
    | "parses";
  const [addTarget, setAddTarget] = useState<AddTarget | null>(null);

  /* 新建弹窗 */
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  /* 删除确认 */
  const [deleteTarget, setDeleteTarget] = useState<ProfileListItem | null>(null);

  /* 移动端：详情面板是否覆盖到屏幕上（桌面端常显） */
  const [mobilePaneOpen, setMobilePaneOpen] = useState(false);

  /* 详情面板当前分区标签 */
  const [zoneTab, setZoneTab] = useState("sites");

  /* 原文（配置 JSON）视图 */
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
        void fetch("/api/resource-sites")
          .then((r) => r.json() as Promise<{ items: ResourceSite[] }>)
          .then((b) => setResourceSites(b.items)),
        void fetch("/api/lives")
          .then((r) => r.json() as Promise<{ items: LiveGroupLite[] }>)
          .then((b) => setLiveGroups(b.items)),
        void fetch("/api/external-live-sources")
          .then((r) => r.json() as Promise<{ items: ExternalLiveSourceLite[] }>)
          .then((b) => setExternalLiveSources(b.items)),
        void fetch("/api/parses")
          .then((r) => r.json() as Promise<{ items: Parse[] }>)
          .then((b) => setParses(b.items)),
      ]);
      setLoading(false);
    })();
  }, [loadProfiles, loadPool]);

  /* 选中 Jar 包后拉取其绑定的 Java 接口列表；未选包时清空 */
  useEffect(() => {
    if (spiderId === "none") {
      setJarInterfaces([]);
      return;
    }
    let cancelled = false;
    void fetch(`/api/settings-pools/spider-jars/${spiderId}/interfaces`)
      .then((r) => (r.ok ? (r.json() as Promise<{ items: typeof jarInterfaces }>) : { items: [] }))
      .then((body) => {
        if (!cancelled) setJarInterfaces(body.items);
      })
      .catch(() => {
        if (!cancelled) setJarInterfaces([]);
      });
    return () => {
      cancelled = true;
    };
  }, [spiderId]);

  /* 选中方案变化：拉取成员回填草稿，并记录基线、回到只读 */
  useEffect(() => {
    if (selectedId === null) return;
    let cancelled = false;
    void (async () => {
      const res = await fetch(`/api/profiles/${selectedId}/members`);
      if (!res.ok || cancelled) return;
      const body = (await res.json()) as {
        siteIds: number[];
        parseIds: number[];
        liveMembers?: ProfileLiveMember[];
        siteOverrides?: Array<{
          siteId: number;
          searchable?: number | null;
          quickSearch?: number | null;
          filterable?: number | null;
          hide?: number | null;
          categories?: string[] | null;
          style?: string | null;
          playerType?: number | null;
          playerUrl?: string | null;
          clickSelector?: string | null;
        }>;
        flagValues: string[];
      };
      if (cancelled) return;
      const profile = profiles.find((p) => p.id === selectedId);
      const nextName = profile?.name ?? "";
      const nextWallpaperId = String(profile?.wallpaperId ?? "none");
      const nextSpiderId = String(profile?.spiderId ?? "none");
      const nextMembers = {
        siteIds: new Set(body.siteIds),
        parseIds: new Set(body.parseIds),
        liveMembers: body.liveMembers ?? [],
      };
      const nextOverrides: SiteOverrides = Object.fromEntries(
        (body.siteOverrides ?? []).map((o) => [
          o.siteId,
          {
            searchable: o.searchable == null ? "" : String(o.searchable),
            quickSearch: o.quickSearch == null ? "" : String(o.quickSearch),
            filterable: o.filterable == null ? "" : String(o.filterable),
            hide: o.hide == null ? "" : String(o.hide),
            categories: o.categories ?? [],
            style: o.style ?? "",
            playerType: o.playerType == null ? "" : String(o.playerType),
            playerUrl: o.playerUrl ?? "",
            clickSelector: o.clickSelector ?? "",
          },
        ]),
      );
      setName(nextName);
      setMembers(nextMembers);
      setSiteOverrides(nextOverrides);
      setOverrideTarget(null);
      setFlagValues(body.flagValues);
      setWallpaperId(nextWallpaperId);
      setSpiderId(nextSpiderId);
      setBaseline({
        name: nextName,
        members: {
          siteIds: new Set(nextMembers.siteIds),
          parseIds: new Set(nextMembers.parseIds),
          liveMembers: [...nextMembers.liveMembers],
        },
        siteOverrides: { ...nextOverrides },
        flagValues: [...body.flagValues],
        wallpaperId: nextWallpaperId,
        spiderId: nextSpiderId,
      });
      setAddTarget(null);
      setMode("view");
    })();
    return () => {
      cancelled = true;
    };
    // profiles 变化时仅重算回填值，避免循环拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  /* ---------------- 草稿快照 / 模式切换 ---------------- */

  function snapshot(): SettingsDraft {
    return {
      name,
      flagValues: [...flagValues],
      wallpaperId,
      spiderId,
      members: {
        siteIds: new Set(members.siteIds),
        parseIds: new Set(members.parseIds),
        liveMembers: [...members.liveMembers],
      },
      siteOverrides: cloneOverrides(siteOverrides),
    };
  }

  function applyDraft(draft: SettingsDraft) {
    setName(draft.name);
    setFlagValues([...draft.flagValues]);
    setWallpaperId(draft.wallpaperId);
    setSpiderId(draft.spiderId);
    setMembers({
      siteIds: new Set(draft.members.siteIds),
      parseIds: new Set(draft.members.parseIds),
      liveMembers: [...draft.members.liveMembers],
    });
    setSiteOverrides(cloneOverrides(draft.siteOverrides));
    setOverrideTarget(null);
  }

  function startEdit() {
    setBaseline(snapshot());
    setMode("edit");
  }

  function cancelEdit() {
    if (baseline) applyDraft(baseline);
    setAddTarget(null);
    setMode("view");
  }

  /* ---------------- 编辑态勾选辅助 ---------------- */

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

  const siteById = useMemo(
    () => new Map<number, Site>(sites.map((s) => [s.id, s] as const)),
    [sites],
  );

  /** 同一真实站点只能选一个接口：勾选时自动移除同站点的其他接口 */
  function toggleSiteMember(id: number, checked: boolean) {
    if (checked) {
      const current = siteById.get(id);
      if (current?.siteId) {
        const conflict = [...members.siteIds].some(
          (other) => other !== id && siteById.get(other)?.siteId === current.siteId,
        );
        if (conflict) notify.warning("同一站点只能选择一个接口，已自动替换");
      }
    }
    setMembers((m) => {
      const next = new Set(m.siteIds);
      if (!checked) {
        next.delete(id);
        return { ...m, siteIds: next };
      }
      const current = siteById.get(id);
      if (current?.siteId) {
        for (const other of m.siteIds) {
          if (other !== id && siteById.get(other)?.siteId === current.siteId) next.delete(other);
        }
      }
      next.add(id);
      return { ...m, siteIds: next };
    });
  }

  /** 按站点加入其默认接口（未设置时取创建最早的接口） */
  function addDefaultInterface(siteId: number) {
    const resource = resourceSites.find((r) => r.id === siteId);
    const candidates = sites.filter((s) => s.siteId === siteId);
    const chosen = candidates.find((s) => s.id === resource?.defaultInterfaceId) ?? candidates[0];
    if (!chosen) return;
    toggleSiteMember(chosen.id, true);
  }

  /** 列表顺序：已选站点按方案顺序在前（可拖动重排），未选站点按池序在后 */
  const orderedSites = useMemo(() => {
    const selected = [...members.siteIds]
      .map((id) => siteById.get(id))
      .filter((s): s is Site => s !== undefined);
    const selectedIds = new Set(selected.map((s) => s.id));
    return [...selected, ...sites.filter((s) => !selectedIds.has(s.id))];
  }, [members.siteIds, siteById, sites]);

  /** 站点候选：按搜索/类型/标签筛选，再分页；勾选按 id 去重，跨页保留 */
  const filteredSites = useMemo(() => {
    const q = siteSearch.trim().toLowerCase();
    return orderedSites.filter((s) => {
      if (q && !s.name.toLowerCase().includes(q) && !s.url.toLowerCase().includes(q)) return false;
      if (siteTypes.length && !siteTypes.includes(s.type)) return false;
      if (
        s.type === 3 &&
        siteSpiderTypes.length &&
        (!s.spiderType || !siteSpiderTypes.includes(s.spiderType))
      )
        return false;
      return true;
    });
  }, [orderedSites, siteSearch, siteTypes, siteSpiderTypes]);

  useEffect(() => {
    setSitePage(1);
  }, [siteSearch, siteTypes, siteSpiderTypes]);

  const sitePageCount = Math.max(1, Math.ceil(filteredSites.length / sitePageSize));
  const pagedSites = {
    items: filteredSites.slice((sitePage - 1) * sitePageSize, sitePage * sitePageSize),
    page: sitePage,
    pageCount: sitePageCount,
  };

  /** 按站点分组展示接口；未关联接口的每条自成一组，归入「未分组」 */
  const groupedPagedSites = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; label: string; siteId: number | null; items: Site[] }
    >();
    for (const s of pagedSites.items) {
      const key = s.siteId ? `site-${s.siteId}` : "ungrouped";
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          label: s.siteId ? (s.siteName ?? `站点 #${s.siteId}`) : "未分组",
          siteId: s.siteId ?? null,
          items: [],
        };
        groups.set(key, group);
      }
      group.items.push(s);
    }
    return [...groups.values()];
  }, [pagedSites.items]);

  /** 同一站点只保留第一个被选中的接口；未关联接口各自独立 */
  function dedupeSiteSet(input: Set<number>): Set<number> {
    const seen = new Set<number>();
    const result = new Set<number>();
    for (const id of input) {
      const siteId = siteById.get(id)?.siteId;
      const key = siteId ?? -id;
      if (seen.has(key)) continue;
      seen.add(key);
      result.add(id);
    }
    return result;
  }

  /** 筛选结果整体全选 / 反选（含其他页的站点） */
  function selectAllFilteredSites() {
    setMembers((m) => {
      const next = new Set(m.siteIds);
      filteredSites.forEach((s) => next.add(s.id));
      return { ...m, siteIds: dedupeSiteSet(next) };
    });
  }

  function invertFilteredSites() {
    setMembers((m) => {
      const next = new Set(m.siteIds);
      const filteredIds = new Set(filteredSites.map((s) => s.id));
      for (const id of filteredIds) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      return { ...m, siteIds: dedupeSiteSet(next) };
    });
  }

  /** 拖动重排：把 source 插到 target 的位置；未选站点不参与排序 */
  function handleSiteDrop(sourceId: number, targetId: number) {
    if (sourceId === targetId) return;
    setMembers((m) => {
      if (!m.siteIds.has(sourceId) || !m.siteIds.has(targetId)) return m;
      const ids = [...m.siteIds];
      const from = ids.indexOf(sourceId);
      const to = ids.indexOf(targetId);
      if (from < 0 || to < 0) return m;
      ids.splice(from, 1);
      ids.splice(to, 0, sourceId);
      return { ...m, siteIds: new Set(ids) };
    });
  }

  /* ---------------- 成员展示/播放覆盖（编辑态弹窗） ---------------- */

  function openOverride(siteId: number) {
    setOverrideTarget(siteId);
    setOverrideDraft({ ...(siteOverrides[siteId] ?? EMPTY_OVERRIDE) });
    setOverrideCategoryDraft("");
    const parsed = parseStyle(siteOverrides[siteId]?.style ?? "");
    setStyleDraft(
      parsed ? { type: parsed.type, ratio: String(parsed.ratio) } : { ...EMPTY_STYLE_DRAFT },
    );
  }

  function addOverrideCategory() {
    const category = overrideCategoryDraft.trim();
    if (!category || overrideDraft.categories.includes(category)) return;
    setOverrideDraft({ ...overrideDraft, categories: [...overrideDraft.categories, category] });
    setOverrideCategoryDraft("");
  }

  function commitOverride() {
    if (overrideTarget === null) return;
    const committed: SiteOverrideDraft = {
      ...overrideDraft,
      style:
        styleDraft.type === STYLE_NONE
          ? ""
          : serializeStyle({ type: styleDraft.type, ratio: styleDraft.ratio }),
    };
    const hasAny =
      committed.searchable !== "" ||
      committed.quickSearch !== "" ||
      committed.filterable !== "" ||
      committed.hide !== "" ||
      committed.categories.length > 0 ||
      committed.style.trim() !== "" ||
      committed.playerType !== "" ||
      committed.playerUrl.trim() !== "" ||
      committed.clickSelector.trim() !== "";
    setSiteOverrides((prev) => {
      const next = { ...prev };
      if (hasAny) next[overrideTarget] = committed;
      else delete next[overrideTarget];
      return next;
    });
    setOverrideTarget(null);
  }

  /** 指针拖动：克隆整行做绝对定位浮层跟随鼠标，松开时按 elementFromPoint 找目标行重排。
   * 用指针事件而非原生 DnD，浮层完全可控（不透明、整块跟随）。
   */
  function startSiteDrag(e: ReactPointerEvent<HTMLSpanElement>, siteId: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    const row = e.currentTarget.closest("[data-testid^='site-row-']");
    if (!row) return;
    const rect = row.getBoundingClientRect();
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.style.position = "fixed";
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.zIndex = "9999";
    ghost.style.pointerEvents = "none";
    ghost.classList.add("drag-ghost");
    ghost.style.opacity = "1";
    document.body.appendChild(ghost);

    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    setDragSiteId(siteId);
    document.body.style.userSelect = "none";

    const targetAt = (x: number, y: number): number | null => {
      const row = document.elementFromPoint(x, y)?.closest("[data-testid^='site-row-']");
      const testId = row?.getAttribute("data-testid");
      return testId?.startsWith("site-row-") ? Number(testId.slice(9)) : null;
    };

    const onMove = (ev: PointerEvent) => {
      ghost.style.left = `${ev.clientX - offsetX}px`;
      ghost.style.top = `${ev.clientY - offsetY}px`;
      const target = targetAt(ev.clientX, ev.clientY);
      setDropTargetId(target !== siteId ? target : null);
    };
    const onUp = (ev: PointerEvent) => {
      const target = targetAt(ev.clientX, ev.clientY);
      if (target !== null && target !== siteId) handleSiteDrop(siteId, target);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      ghost.remove();
      document.body.style.userSelect = "";
      setDragSiteId(null);
      setDropTargetId(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  const parseGroupView: MemberGroup = useMemo(
    () => ({
      key: "parses",
      label: "全部解析器",
      toggleLabel: "全选解析器",
      items: parses.map((p) => ({ id: p.id, name: p.name, sub: p.url })),
    }),
    [parses],
  );

  /* ---------------- 选项库与当前配置视图 ---------------- */

  const flagOptions: AddOption[] = useMemo(
    () => pool.flagValues.map((v) => ({ value: v, label: v })),
    [pool.flagValues],
  );
  const wallpaperOptions: AddOption[] = useMemo(
    () => [
      { value: "none", label: "不设置" },
      ...pool.wallpapers.map((w) => ({ value: String(w.id), label: w.name, sub: w.url })),
    ],
    [pool.wallpapers],
  );
  const spiderOptions: AddOption[] = useMemo(
    () => [
      { value: "none", label: "不设置" },
      ...pool.spiderJars.map((j) => ({ value: String(j.id), label: j.name, sub: j.url })),
    ],
    [pool.spiderJars],
  );
  const siteOptions: AddOption[] = useMemo(
    () => sites.map((s) => ({ value: String(s.id), label: s.siteName ?? s.name, sub: s.url })),
    [sites],
  );
  const subscriptionOptions: AddOption[] = useMemo(
    () =>
      pool.subscriptions.map((s) => ({
        value: String(s.id),
        label: s.name,
        sub: `/api/live/s/${s.slug}.txt`,
      })),
    [pool.subscriptions],
  );
  const liveGroupOptions: AddOption[] = useMemo(
    () =>
      liveGroups.map((g) => ({
        value: String(g.id),
        label: g.name,
        sub: `${g.channels.length} 个频道`,
      })),
    [liveGroups],
  );
  const externalLiveSourceOptions: AddOption[] = useMemo(
    () => externalLiveSources.map((s) => ({ value: String(s.id), label: s.name, sub: s.url })),
    [externalLiveSources],
  );
  const parseOptions: AddOption[] = useMemo(
    () => parses.map((p) => ({ value: String(p.id), label: p.name, sub: p.url })),
    [parses],
  );

  const liveGroupById = useMemo(
    () => new Map(liveGroups.map((g) => [g.id, g] as const)),
    [liveGroups],
  );
  const externalLiveSourceById = useMemo(
    () => new Map(externalLiveSources.map((s) => [s.id, s] as const)),
    [externalLiveSources],
  );
  const subscriptionById = useMemo(
    () => new Map(pool.subscriptions.map((s) => [s.id, s] as const)),
    [pool.subscriptions],
  );
  const parseById = useMemo(
    () => new Map<number, Parse>(parses.map((p) => [p.id, p] as const)),
    [parses],
  );
  const wallpaperById = useMemo(
    () => new Map(pool.wallpapers.map((w) => [w.id, w] as const)),
    [pool.wallpapers],
  );

  const wallpaperViewItem: ViewItem | null =
    wallpaperId === "none"
      ? null
      : {
          key: wallpaperId,
          label: wallpaperById.get(Number(wallpaperId))?.name ?? "（已失效）",
          sub: wallpaperById.get(Number(wallpaperId))?.url,
        };
  /** 只读态站点表格行：名称 + 接口 + 三个开关覆盖项 */
  const siteReadonlyRows: SiteReadonlyRow[] = [...members.siteIds].map((id) => {
    const s = siteById.get(id);
    const override = siteOverrides[id];
    return {
      key: String(id),
      name: s?.name ?? `站点 #${id}（已删除）`,
      siteName: s?.siteName ?? undefined,
      url: s?.url ?? "",
      jarLabel:
        s?.spiderType === "java"
          ? `${JAR_LINK_SYMBOL} JAR: ${
              s.jarId ? (pool.spiderJars.find((j) => j.id === s.jarId)?.name ?? "已失效") : "未绑定"
            }`
          : undefined,
      searchable: switchLabel(override?.searchable, "1"),
      quickSearch: switchLabel(override?.quickSearch, "1"),
      hide: switchLabel(override?.hide, "0"),
    };
  });
  const liveMemberLabel = (m: ProfileLiveMember): string => {
    if (m.kind === "group") return liveGroupById.get(m.id)?.name ?? `频道组 #${m.id}（已删除）`;
    if (m.kind === "external") {
      const s = externalLiveSourceById.get(m.id);
      return s ? `${s.name} · ${s.url}` : `外部直播源 #${m.id}（已删除）`;
    }
    const sub = subscriptionById.get(m.id);
    return sub
      ? `${sub.name} · ${m.form === "builtin" ? "内置" : "外链"}`
      : `直播方案 #${m.id}（已删除）`;
  };
  /** 只读态直播频道表格行：按成员顺序映射频道组 / 外部订阅 / 内部订阅 */
  const liveReadonlyRows: LiveReadonlyRow[] = members.liveMembers.map((m) => {
    if (m.kind === "group") {
      const g = liveGroupById.get(m.id);
      return {
        key: `group-${m.id}`,
        name: g?.name ?? `频道组 #${m.id}（已删除）`,
        kindLabel: "频道组",
        address: g ? `${g.channels.length} 个频道` : "—",
        href: `#/liveGroups/${m.id}`,
      };
    }
    if (m.kind === "external") {
      const s = externalLiveSourceById.get(m.id);
      return {
        key: `external-${m.id}`,
        name: s?.name ?? `外部直播源 #${m.id}（已删除）`,
        kindLabel: "外部订阅",
        address: s?.url ?? "—",
        href: `#/external-live/${m.id}`,
      };
    }
    const sub = subscriptionById.get(m.id);
    return {
      key: `subscription-${m.id}`,
      name: sub?.name ?? `直播方案 #${m.id}（已删除）`,
      kindLabel: "内部订阅",
      address: sub ? `/api/live/s/${sub.slug}.txt` : "—",
      href: `#/liveSubscriptions/${m.id}`,
    };
  });
  const parseViewItems: ViewItem[] = [...members.parseIds].map((id) => {
    const p = parseById.get(id);
    return { key: String(id), label: p?.name ?? `解析器 #${id}（已删除）`, sub: p?.url };
  });

  /** 某一类型的成员改为勾选结果：保留未取消的旧成员位置与形式，新成员追加到末尾 */
  function setLiveMemberSelection(kind: ProfileLiveMember["kind"], values: string[]) {
    setMembers((m) => {
      const wanted = new Set(values.map(Number));
      const kept = m.liveMembers.filter((x) => x.kind !== kind || wanted.has(x.id));
      const existingIds = new Set(kept.filter((x) => x.kind === kind).map((x) => x.id));
      const added: ProfileLiveMember[] = [...wanted]
        .filter((id) => !existingIds.has(id))
        .map((id) => ({
          kind,
          id,
          ...(kind === "subscription" ? { form: "external" as const } : {}),
        }));
      return { ...m, liveMembers: [...kept, ...added] };
    });
  }

  /** 按当前 addTarget 提供弹窗配置 */
  function currentAddDialog(): {
    title: string;
    options: AddOption[];
    selected: string[];
    multiple: boolean;
    onConfirm: (values: string[]) => void;
  } {
    switch (addTarget) {
      case "flags":
        return {
          title: "添加 flags",
          options: flagOptions,
          selected: flagValues,
          multiple: true,
          onConfirm: (v) => setFlagValues(v),
        };
      case "wallpapers":
        return {
          title: "设置壁纸",
          options: wallpaperOptions,
          selected: [wallpaperId],
          multiple: false,
          onConfirm: (v) => setWallpaperId(v[0] ?? "none"),
        };
      case "spiderJars":
        return {
          title: "设置 Spider jar",
          options: spiderOptions,
          selected: [spiderId],
          multiple: false,
          onConfirm: (v) => setSpiderId(v[0] ?? "none"),
        };
      case "sites":
        return {
          title: "添加站点成员",
          options: siteOptions,
          selected: [...members.siteIds].map(String),
          multiple: true,
          onConfirm: (v) => setMembers((m) => ({ ...m, siteIds: new Set(v.map(Number)) })),
        };
      case "liveGroups":
        return {
          title: "添加频道组成员",
          options: liveGroupOptions,
          selected: members.liveMembers.filter((m) => m.kind === "group").map((m) => String(m.id)),
          multiple: true,
          onConfirm: (v) => setLiveMemberSelection("group", v),
        };
      case "externalLiveSources":
        return {
          title: "添加外部直播源成员",
          options: externalLiveSourceOptions,
          selected: members.liveMembers
            .filter((m) => m.kind === "external")
            .map((m) => String(m.id)),
          multiple: true,
          onConfirm: (v) => setLiveMemberSelection("external", v),
        };
      case "subscriptions":
        return {
          title: "添加直播方案成员",
          options: subscriptionOptions,
          selected: members.liveMembers
            .filter((m) => m.kind === "subscription")
            .map((m) => String(m.id)),
          multiple: true,
          onConfirm: (v) => setLiveMemberSelection("subscription", v),
        };
      case "parses":
        return {
          title: "添加解析器成员",
          options: parseOptions,
          selected: [...members.parseIds].map(String),
          multiple: true,
          onConfirm: (v) => setMembers((m) => ({ ...m, parseIds: new Set(v.map(Number)) })),
        };
      default:
        return { title: "", options: [], selected: [], multiple: true, onConfirm: () => {} };
    }
  }

  /* ---------------- 保存 ---------------- */

  async function handleSave() {
    if (!current) return;
    if (!name.trim()) {
      notify.error("方案名称不能为空");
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
        notify.error(body.error ?? "保存失败");
        return;
      }
      const membersRes = await fetch(`/api/profiles/${current.id}/members`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteIds: [...members.siteIds],
          parseIds: [...members.parseIds],
          liveMembers: members.liveMembers,
          siteOverrides: Object.entries(siteOverrides)
            .filter(([id]) => members.siteIds.has(Number(id)))
            .map(([id, o]) => ({
              siteId: Number(id),
              searchable: o.searchable === "" ? null : Number(o.searchable),
              quickSearch: o.quickSearch === "" ? null : Number(o.quickSearch),
              filterable: o.filterable === "" ? null : Number(o.filterable),
              hide: o.hide === "" ? null : Number(o.hide),
              categories: o.categories.length ? o.categories : null,
              style: o.style.trim() || null,
              playerType: o.playerType === "" ? null : Number(o.playerType),
              playerUrl: o.playerUrl.trim() || null,
              clickSelector: o.clickSelector.trim() || null,
            })),
        }),
      });
      if (!membersRes.ok) {
        const body = (await membersRes.json().catch(() => ({}))) as { error?: string };
        notify.error(body.error ?? "保存失败");
        return;
      }
      notify.success("方案已保存");
      setBaseline(snapshot());
      setMode("view");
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
    notify.success("方案已创建，点「编辑」添加成员后保存即可生效");
    setCreateOpen(false);
    setNewName("");
    setNewSlug("");
    setCreateError(null);
    await loadProfiles(body.id);
  }

  /* ---------------- JSON 原文视图 ---------------- */

  /** 按当前方案 slug 拉取输出 JSON */
  async function loadJson(profile: ProfileListItem) {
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

  async function handleDelete(profile: ProfileListItem) {
    const res = await fetch(`/api/profiles/${profile.id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      notify.error(body.error ?? "删除失败");
      return;
    }
    notify.success("方案已删除");
    await loadProfiles();
  }

  if (loading) return <Spinner text="加载方案数据…" />;

  const editing = mode === "edit";
  const showingContent = mode === "content";

  /** 切换原文视图：进入时按当前方案拉取输出 JSON */
  function toggleContent() {
    if (showingContent) {
      setMode("view");
    } else if (current) {
      setMode("content");
      void loadJson(current);
    }
  }

  /** 方案名称 + 输出地址：编辑态与只读态共用，避免重复 JSX */
  const basicInfoBlock = (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        {editing ? (
          <>
            <Label htmlFor="profile-name">方案名称</Label>
            <Input
              id="profile-name"
              aria-label="方案名称"
              value={name}
              maxLength={50}
              onChange={(e) => setName(e.target.value)}
            />
          </>
        ) : (
          <>
            <Label>方案名称</Label>
            <div
              data-testid="profile-name-view"
              className="rounded-base bg-muted px-2.5 py-1.5 text-sm"
            >
              {name}
            </div>
          </>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>输出地址（复制填入 TVBox）</Label>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-base bg-muted px-2.5 py-1.5 font-mono text-xs">
            {outputUrls && <ExternalLink href={outputUrls.json} />}
          </code>
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0"
            onClick={() => {
              void navigator.clipboard.writeText(outputUrls?.json ?? "");
              notify.success("配置地址已复制");
            }}
          >
            <Copy />
            复制
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section className="relative flex h-full min-h-0 gap-6">
        {/* 左：方案列表（chats 布局的侧栏列） */}
        <div className="flex w-full flex-col gap-2 sm:w-56 lg:w-72 2xl:w-80">
          <div className="flex items-center justify-between py-2">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">接口方案</h1>
              <Layers size={20} className="text-muted-foreground" />
            </div>
            <Button
              size="icon"
              variant="ghost"
              aria-label="新建方案"
              className="rounded-lg"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="stroke-muted-foreground" />
            </Button>
          </div>
          <ScrollArea className="-mx-3 h-full overflow-scroll p-3">
            {profiles.length === 0 ? (
              <StateEmpty description="还没有方案" />
            ) : (
              <ul className="divide-y divide-border">
                {profiles.map((p) => (
                  <li
                    key={p.id}
                    className={cn(
                      "group flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-2 text-start text-sm hover:bg-accent hover:text-accent-foreground",
                      p.id === selectedId && "sm:bg-muted",
                    )}
                    onClick={() => {
                      setSelectedId(p.id);
                      setMobilePaneOpen(true);
                    }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium">
                        {p.name}
                        {p.slug === "default" && <Lock className="size-3.5 text-subtle" />}
                      </div>
                      <div className="font-mono text-xs text-subtle">
                        {p.slug === "default"
                          ? "/api/config/repo.json"
                          : `/api/config/p/${p.slug}.json`}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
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
          </ScrollArea>
        </div>

        {/* 右：方案详情 / 编辑器（chats 布局的详情面板，移动端覆盖全屏） */}
        {current ? (
          <div
            className={cn(
              "absolute inset-0 start-full z-50 hidden w-full flex-1 flex-col border bg-background shadow-xs sm:static sm:z-auto sm:flex sm:rounded-md",
              mobilePaneOpen && "inset-s-0 flex",
            )}
          >
            {/* 面板顶栏：标题 + 操作（保存/取消常驻可见） */}
            <div className="flex flex-none items-center justify-between gap-2 bg-card p-4 shadow-sm sm:rounded-t-md">
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  size="icon"
                  variant="ghost"
                  className="-ms-2 sm:hidden"
                  aria-label="返回方案列表"
                  onClick={() => setMobilePaneOpen(false)}
                >
                  <ArrowLeft />
                </Button>
                <div className="flex min-w-0 items-center gap-2 text-base font-semibold">
                  <span className="truncate">
                    {editing ? "编辑方案" : showingContent ? "方案原文" : "方案详情"}：{name}
                  </span>
                  {isDefault && <Badge variant="outline">默认方案 · 地址固定</Badge>}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!editing && (
                  <Button variant="secondary" size="sm" onClick={toggleContent}>
                    {showingContent ? "返回详情" : "查看内容"}
                  </Button>
                )}
                {!editing && (
                  <Button
                    size="sm"
                    aria-label="编辑方案"
                    data-testid="edit-profile"
                    onClick={startEdit}
                  >
                    <Pencil />
                    编辑
                  </Button>
                )}
                {editing && (
                  <>
                    <Button variant="secondary" data-testid="cancel-edit" onClick={cancelEdit}>
                      取消编辑
                    </Button>
                    <Button disabled={saving} onClick={() => void handleSave()}>
                      保存方案
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* 面板内容：滚动 */}
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {showingContent ? (
                <div className="flex h-full min-h-0 flex-col" data-testid="config-json-block">
                  {jsonLoading && <Spinner text="正在读取输出…" />}
                  {jsonError && <p className="text-xs text-danger">加载失败：{jsonError}</p>}
                  {jsonConfig && (
                    <div
                      data-testid="config-json"
                      className="min-h-0 flex-1 overflow-auto rounded-base bg-muted p-4 text-xs"
                    >
                      <JsonViewThemed
                        value={jsonConfig}
                        displayDataTypes={false}
                        shortenTextAfterLength={80}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  {basicInfoBlock}

                  {!editing ? (
                    /* ---------------- 只读视图：只展示当前配置 ---------------- */
                    <ZoneTabs value={zoneTab} onValueChange={setZoneTab}>
                      <TabsContent value="sites" className="flex flex-col gap-5">
                        <SiteReadonlyTable rows={siteReadonlyRows} />
                      </TabsContent>

                      <TabsContent value="live" className="flex flex-col gap-5">
                        <LiveReadonlyTable rows={liveReadonlyRows} />
                      </TabsContent>

                      <TabsContent value="parse" className="flex flex-col gap-5">
                        <Section title="flags">
                          <div className="rounded-base border border-border p-3">
                            <div className="flex items-start gap-2">
                              <Label className="w-24 shrink-0 text-xs text-muted-foreground">
                                flags
                              </Label>
                              <div className="flex flex-1 flex-wrap gap-1.5">
                                {flagValues.length === 0 ? (
                                  <span className="text-xs text-subtle">未设置 flags</span>
                                ) : (
                                  flagValues.map((v) => (
                                    <Badge key={v} variant="outline" className="font-mono">
                                      {v}
                                    </Badge>
                                  ))
                                )}
                              </div>
                            </div>
                          </div>
                        </Section>
                        <Section title={`解析器成员（${parseViewItems.length}）`}>
                          <ReadOnlyList items={parseViewItems} empty="未添加解析器" />
                        </Section>
                      </TabsContent>

                      <TabsContent value="system" className="flex flex-col gap-5">
                        <Section title="壁纸">
                          <div className="flex items-start gap-2 rounded-base border border-border p-3">
                            <Label className="w-24 shrink-0 text-xs text-muted-foreground">
                              壁纸
                            </Label>
                            <div className="min-w-0 flex-1 text-sm">
                              {wallpaperViewItem ? (
                                <>
                                  <span className="font-medium">{wallpaperViewItem.label}</span>
                                  {wallpaperViewItem.sub && (
                                    <span className="ml-2 font-mono text-xs text-subtle">
                                      {wallpaperViewItem.sub}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="text-xs text-subtle">不设置</span>
                              )}
                            </div>
                          </div>
                        </Section>
                      </TabsContent>
                    </ZoneTabs>
                  ) : (
                    /* ---------------- 编辑视图：仅展示已配置项 + 添加按钮 ---------------- */
                    <ZoneTabs value={zoneTab} onValueChange={setZoneTab}>
                      <TabsContent value="sites" className="flex flex-col gap-5">
                        <Section title="Spider jar（单选，可不设）">
                          <Select value={spiderId} onValueChange={setSpiderId}>
                            <SelectTrigger
                              className="w-full"
                              aria-label="Spider jar（单选，可不设）"
                            >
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
                          {spiderId !== "none" && (
                            <div className="mt-2 rounded-base border border-border">
                              <div className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
                                包内 Java 接口（勾选加入方案成员）
                              </div>
                              {jarInterfaces.length === 0 ? (
                                <p className="px-3 py-3 text-xs text-subtle">
                                  该 Jar 包暂无绑定的 Java 站点接口
                                </p>
                              ) : (
                                <ul className="divide-y divide-border">
                                  {jarInterfaces.map((item) => (
                                    <li key={item.id} className="flex items-center gap-2 px-3 py-2">
                                      <Checkbox
                                        checked={members.siteIds.has(item.id)}
                                        onCheckedChange={(checked) =>
                                          toggleSiteMember(item.id, checked === true)
                                        }
                                        aria-label={`选择包内接口 ${item.siteName ?? item.name}`}
                                      />
                                      <span className="min-w-0 flex-1 truncate text-sm">
                                        {item.siteName ?? item.name}
                                      </span>
                                      <span className="truncate font-mono text-xs text-subtle">
                                        {item.url}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </Section>
                        <Section title={`站点成员（已选 ${members.siteIds.size}）`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              placeholder="按名称或地址筛选站点"
                              aria-label="站点筛选"
                              className="w-56"
                              value={siteSearch}
                              onChange={(e) => setSiteSearch(e.target.value)}
                            />
                            <TypeTreeFilter
                              selectedTypes={siteTypes}
                              selectedSpiderTypes={siteSpiderTypes}
                              onChange={(types, spiderTypes) => {
                                setSiteTypes(types);
                                setSiteSpiderTypes(spiderTypes);
                              }}
                            />
                            <Button variant="ghost" size="sm" onClick={selectAllFilteredSites}>
                              全选筛选结果
                            </Button>
                            <Button variant="ghost" size="sm" onClick={invertFilteredSites}>
                              反选筛选结果
                            </Button>
                          </div>
                          {sites.length === 0 ? (
                            <p className="text-xs text-subtle">还没有站点——先到「站点」添加</p>
                          ) : filteredSites.length === 0 ? (
                            <p className="text-xs text-subtle">没有匹配的站点</p>
                          ) : (
                            <>
                              <p className="text-xs text-muted-foreground">
                                已选站点排在前面，按住行尾手柄拖动即可调整顺序；新勾选的站点排在末尾。
                              </p>
                              <div className="flex flex-col gap-2">
                                {groupedPagedSites.map((group) => (
                                  <div
                                    key={group.key}
                                    className="rounded-base border border-border"
                                  >
                                    <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-1.5">
                                      <span className="text-sm font-medium">{group.label}</span>
                                      {group.siteId !== null && (
                                        <Button
                                          variant="link"
                                          size="sm"
                                          className="ml-auto px-1"
                                          onClick={() => addDefaultInterface(group.siteId!)}
                                        >
                                          加入默认接口
                                        </Button>
                                      )}
                                    </div>
                                    <div className="divide-y divide-border">
                                      {group.items.map((s) => {
                                        const selected = members.siteIds.has(s.id);
                                        return (
                                          <div
                                            key={s.id}
                                            data-testid={`site-row-${s.id}`}
                                            className={cn(
                                              "flex items-center px-3 py-1.5",
                                              dragSiteId === s.id &&
                                                "opacity-60 ring-1 ring-border",
                                              dropTargetId === s.id &&
                                                "bg-muted/60 ring-1 ring-primary/50",
                                            )}
                                          >
                                            <label className="flex cursor-pointer items-center gap-2.5">
                                              <Checkbox
                                                checked={selected}
                                                onCheckedChange={(checked) =>
                                                  toggleSiteMember(s.id, checked === true)
                                                }
                                                aria-label={`选择 ${s.name}`}
                                              />
                                              <span className="font-medium">{s.name}</span>
                                            </label>
                                            <span className="min-w-0 flex-1 truncate pl-2.5 font-mono text-xs text-subtle">
                                              {s.url}
                                            </span>
                                            {selected && (
                                              <Button
                                                variant="link"
                                                size="sm"
                                                className="shrink-0 px-2"
                                                onClick={() => openOverride(s.id)}
                                              >
                                                站点设置{siteOverrides[s.id] ? " · 已覆盖" : ""}
                                              </Button>
                                            )}
                                            {selected ? (
                                              <span
                                                title="拖动调整顺序"
                                                aria-label={`拖动排序 ${s.name}`}
                                                className="cursor-grab text-subtle active:cursor-grabbing"
                                                onPointerDown={(e) => startSiteDrag(e, s.id)}
                                              >
                                                <GripVertical className="size-4" />
                                              </span>
                                            ) : (
                                              <span
                                                className="size-4 shrink-0"
                                                aria-hidden="true"
                                              />
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ))}
                              </div>
                              {/* 单页时隐藏分页条（沿用旧 TablePagination 的约定） */}
                              {sitePageCount > 1 && (
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                                  <span className="tabular-nums">
                                    第 {sitePage} / {sitePageCount} 页
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled={sitePage <= 1}
                                      onClick={() => setSitePage((p) => Math.max(1, p - 1))}
                                    >
                                      上一页
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled={sitePage >= sitePageCount}
                                      onClick={() =>
                                        setSitePage((p) => Math.min(sitePageCount, p + 1))
                                      }
                                    >
                                      下一页
                                    </Button>
                                    <Select
                                      value={String(sitePageSize)}
                                      onValueChange={(value) => {
                                        setSitePageSize(Number(value));
                                        setSitePage(1);
                                      }}
                                    >
                                      <SelectTrigger className="h-8 w-20" aria-label="每页条数">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {[20, 50, 100].map((size) => (
                                          <SelectItem key={size} value={String(size)}>
                                            {size}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                </div>
                              )}
                            </>
                          )}
                        </Section>
                      </TabsContent>

                      <TabsContent value="live" className="flex flex-col gap-5">
                        <Section
                          title={`直播成员（已选 ${members.liveMembers.length}）`}
                          action={
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                variant="secondary"
                                data-testid="add-live-group"
                                onClick={() => setAddTarget("liveGroups")}
                              >
                                <Plus />
                                频道组
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                data-testid="add-external-live-source"
                                onClick={() => setAddTarget("externalLiveSources")}
                              >
                                <Plus />
                                外部直播源
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                data-testid="add-subscription"
                                onClick={() => setAddTarget("subscriptions")}
                              >
                                <Plus />
                                直播方案
                              </Button>
                            </div>
                          }
                        >
                          <div data-testid="live-members-list">
                            <SortableRows
                              items={members.liveMembers}
                              getKey={(m) => `${m.kind}-${m.id}`}
                              onReorder={(from, to) =>
                                setMembers((m) => ({
                                  ...m,
                                  liveMembers: reorder(m.liveMembers, from, to),
                                }))
                              }
                              onRemove={(i) =>
                                setMembers((m) => ({
                                  ...m,
                                  liveMembers: m.liveMembers.filter((_, idx) => idx !== i),
                                }))
                              }
                              emptyText="尚未添加直播成员——点右上角按钮添加频道组、外部直播源或直播方案"
                              renderItem={(m) => (
                                <div className="flex items-center gap-2">
                                  <Badge variant="outline" className="shrink-0">
                                    {LIVE_MEMBER_KIND_LABELS[m.kind]}
                                  </Badge>
                                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                                    {liveMemberLabel(m)}
                                  </span>
                                  {m.kind === "subscription" && (
                                    <Select
                                      value={m.form ?? "external"}
                                      onValueChange={(v) =>
                                        setMembers((prev) => ({
                                          ...prev,
                                          liveMembers: prev.liveMembers.map((x) =>
                                            x.kind === "subscription" && x.id === m.id
                                              ? { ...x, form: v as "builtin" | "external" }
                                              : x,
                                          ),
                                        }))
                                      }
                                    >
                                      <SelectTrigger
                                        className="w-28"
                                        data-testid={`live-member-form-${m.kind}-${m.id}`}
                                        aria-label={`${liveMemberLabel(m)} 输出形式`}
                                      >
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="external">外链</SelectItem>
                                        <SelectItem value="builtin">内置</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  )}
                                </div>
                              )}
                            />
                          </div>
                        </Section>
                      </TabsContent>

                      <TabsContent value="parse" className="flex flex-col gap-5">
                        <Section title="flags（可多选）">
                          {pool.flagValues.length === 0 ? (
                            <p className="text-xs text-subtle">flags 池为空——先到「Flags」页维护</p>
                          ) : (
                            <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-base border border-border p-3">
                              {pool.flagValues.map((v) => (
                                <span key={v} className="flex items-center gap-2">
                                  <Checkbox
                                    id={`flag-${v}`}
                                    checked={flagValues.includes(v)}
                                    onCheckedChange={(checked) =>
                                      setFlagValues((prev) =>
                                        checked === true
                                          ? [...prev, v]
                                          : prev.filter((f) => f !== v),
                                      )
                                    }
                                  />
                                  <Label
                                    htmlFor={`flag-${v}`}
                                    className="cursor-pointer font-mono text-sm"
                                  >
                                    {v}
                                  </Label>
                                </span>
                              ))}
                            </div>
                          )}
                        </Section>
                        <Section title={`解析器成员（已选 ${members.parseIds.size}）`}>
                          {parseGroupView.items.length === 0 ? (
                            <p className="text-xs text-subtle">
                              还没有解析器——先到「视频解析」添加
                            </p>
                          ) : (
                            <MemberGroupBlock
                              group={parseGroupView}
                              selected={members.parseIds}
                              onToggleItem={(id, checked) =>
                                setMembers((m) => ({
                                  ...m,
                                  parseIds: toggleItem(m.parseIds, id, checked),
                                }))
                              }
                              onToggleGroup={(ids, checked) =>
                                setMembers((m) => ({
                                  ...m,
                                  parseIds: toggleGroup(m.parseIds, ids, checked),
                                }))
                              }
                            />
                          )}
                        </Section>
                      </TabsContent>

                      <TabsContent value="system" className="flex flex-col gap-5">
                        <Section title="壁纸（单选，可不设）">
                          <Select value={wallpaperId} onValueChange={setWallpaperId}>
                            <SelectTrigger className="w-full" aria-label="壁纸（单选，可不设）">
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
                        </Section>
                      </TabsContent>
                    </ZoneTabs>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 start-full z-50 hidden w-full flex-1 flex-col justify-center rounded-md border bg-card shadow-xs sm:static sm:z-auto sm:flex">
            <div className="flex flex-col items-center space-y-6">
              <div className="flex size-16 items-center justify-center rounded-full border-2 border-border">
                <Layers className="size-8 text-muted-foreground" />
              </div>
              <div className="space-y-2 text-center">
                <h2 className="text-xl font-semibold">接口方案</h2>
                <p className="text-sm text-muted-foreground">
                  选择左侧方案，或新建一个方案开始组合
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 选项库搜索添加弹窗 */}
      {addTarget !== null && (
        <AddOptionsDialog
          open
          onOpenChange={(open) => {
            if (!open) setAddTarget(null);
          }}
          {...currentAddDialog()}
        />
      )}
      {/* 成员展示/播放覆盖弹窗（编辑态） */}
      <Dialog
        open={overrideTarget !== null}
        onOpenChange={(open) => !open && setOverrideTarget(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              站点设置：
              {overrideTarget !== null
                ? (siteById.get(overrideTarget)?.name ?? `站点 #${overrideTarget}`)
                : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <OverrideGroup title="展示与搜索开关" hint="控制站点在客户端的搜索与列表呈现">
              <div className="grid grid-cols-2 gap-3">
                {(
                  Object.keys(SWITCH_OVERRIDE_LABELS) as Array<keyof typeof SWITCH_OVERRIDE_LABELS>
                ).map((key) => (
                  <div key={key} className="flex flex-col gap-1.5">
                    <Label htmlFor={`override-${key}`}>{SWITCH_OVERRIDE_LABELS[key]}</Label>
                    <Select
                      value={overrideDraft[key] || INHERIT}
                      onValueChange={(v) =>
                        setOverrideDraft({ ...overrideDraft, [key]: v === INHERIT ? "" : v })
                      }
                    >
                      <SelectTrigger id={`override-${key}`} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={INHERIT}>继承默认</SelectItem>
                        <SelectItem value="1">是</SelectItem>
                        <SelectItem value="0">否</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </OverrideGroup>
            <OverrideGroup title="分类与展示风格" hint="决定分类入口与封面呈现">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="override-categories">分类白名单 / 重排序</Label>
                <div className="flex gap-2">
                  <Input
                    id="override-categories"
                    placeholder="输入分类后回车，如：电影"
                    maxLength={30}
                    value={overrideCategoryDraft}
                    onChange={(e) => setOverrideCategoryDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addOverrideCategory();
                      }
                    }}
                  />
                  <Button type="button" variant="secondary" onClick={addOverrideCategory}>
                    添加
                  </Button>
                </div>
                {overrideDraft.categories.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {overrideDraft.categories.map((category) => (
                      <Badge key={category} variant="outline">
                        {category}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="size-4 rounded-full p-0"
                          aria-label={`移除分类 ${category}`}
                          onClick={() =>
                            setOverrideDraft({
                              ...overrideDraft,
                              categories: overrideDraft.categories.filter((c) => c !== category),
                            })
                          }
                        >
                          ×
                        </Button>
                      </Badge>
                    ))}
                  </div>
                )}
                <p className="text-xs text-subtle">留空表示不限制分类；按输入顺序输出。</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="override-style-type">展示风格（style）</Label>
                <Select
                  value={styleDraft.type}
                  onValueChange={(v) =>
                    setStyleDraft((prev) => ({ ...prev, type: v as StyleDraft["type"] }))
                  }
                >
                  <SelectTrigger id="override-style-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={STYLE_NONE}>不设置（继承）</SelectItem>
                    {STYLE_TYPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {styleDraft.type !== STYLE_NONE && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="override-style-ratio">宽高比（ratio）</Label>
                    <Input
                      id="override-style-ratio"
                      type="number"
                      min={STYLE_RATIO_MIN}
                      step={0.1}
                      value={styleDraft.ratio}
                      onChange={(e) =>
                        setStyleDraft((prev) => ({ ...prev, ratio: e.target.value }))
                      }
                    />
                    <p className="text-xs text-subtle">
                      宽高比 = 宽度 / 高度，最小 {STYLE_RATIO_MIN}，默认 {STYLE_RATIO_DEFAULT}
                      ；决定封面/缩略图尺寸（rect 还决定每行显示列数）。
                    </p>
                  </div>
                )}
              </div>
            </OverrideGroup>
            <OverrideGroup title="播放设置" hint="按设备/场景覆盖播放行为">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="override-player-type">播放器内核</Label>
                <Select
                  value={overrideDraft.playerType || INHERIT}
                  onValueChange={(v) =>
                    setOverrideDraft({ ...overrideDraft, playerType: v === INHERIT ? "" : v })
                  }
                >
                  <SelectTrigger id="override-player-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={INHERIT}>继承默认</SelectItem>
                    {PLAYER_TYPE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="override-player-url">自定义解析地址（playerUrl）</Label>
                <Input
                  id="override-player-url"
                  placeholder="留空 = 继承默认"
                  maxLength={500}
                  value={overrideDraft.playerUrl}
                  onChange={(e) =>
                    setOverrideDraft({ ...overrideDraft, playerUrl: e.target.value })
                  }
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="override-click-selector">网页嗅探点击选择器（clickSelector）</Label>
                <Input
                  id="override-click-selector"
                  placeholder="留空 = 继承默认；如 ddrk.me;#id"
                  maxLength={500}
                  value={overrideDraft.clickSelector}
                  onChange={(e) =>
                    setOverrideDraft({ ...overrideDraft, clickSelector: e.target.value })
                  }
                />
              </div>
            </OverrideGroup>
            <p className="text-xs text-subtle">全部选择「继承默认」或留空即取消该站点的覆盖。</p>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOverrideTarget(null)}>
                取消
              </Button>
              <Button onClick={commitOverride}>确定</Button>
            </DialogFooter>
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
              <Button type="submit">添加</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除该方案？"
        description={<>删除后「{deleteTarget?.name}」的成员关系一并清除，其配置地址立即失效。</>}
        onConfirm={() => void handleDelete(deleteTarget!)}
      />
    </div>
  );
}

export default function Profiles() {
  return (
    <PageShell fixed>
      <ProfilesPage />
    </PageShell>
  );
}
