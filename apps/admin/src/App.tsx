import { useEffect, useRef, useState } from "react";
import {
  LogOut,
  MonitorPlay,
  Database,
  Image,
  Tag,
  Package,
  Tv,
  Puzzle,
  History,
  Layers,
  Link2,
  FolderTree,
  Boxes,
  BookOpen,
  ChevronDown,
  Settings,
  Globe,
} from "lucide-react";
import Login from "./pages/Login";
import Overview from "./pages/Overview";
import ResourceSites from "./pages/ResourceSites";
import Sites from "./pages/Sites";
import Versions from "./pages/Versions";
import ChannelGroups from "./pages/ChannelGroups";
import LiveGroupDetail from "./pages/LiveGroupDetail";
import LiveChannels from "./pages/LiveChannels";
import LiveSubscriptions from "./pages/LiveSubscriptions";
import ExternalLiveSources from "./pages/ExternalLiveSources";
import ExternalLiveSourceDetail from "./pages/ExternalLiveSourceDetail";
import Parses from "./pages/Parses";
import Profiles from "./pages/Profiles";
import PoolPage from "./pages/PoolPage";
import ExternalConfigs from "./pages/ExternalConfigs";
import SettingsPage from "./pages/Settings";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import { Breadcrumb, type BreadcrumbItem } from "@/components/ui/breadcrumb";

/** 后台导航（票 24）：数据流向两组——资源管理（资源从哪来）与配置管理（配置怎么出） */
const NAV_ITEMS = [
  { key: "overview", label: "概览", icon: MonitorPlay },
  { key: "resourceSites", label: "影视站点", icon: Globe },
  { key: "sites", label: "影视接口", icon: Database },
  { key: "liveGroups", label: "直播分组", icon: FolderTree },
  { key: "liveChannels", label: "直播频道", icon: Tv },
  { key: "liveSubscriptions", label: "直播方案", icon: Tv },
  { key: "parses", label: "解析", icon: Puzzle },
  { key: "flags", label: "Flags", icon: Tag },
  { key: "wallpapers", label: "壁纸", icon: Image },
  { key: "spiderJars", label: "Spider Jar", icon: Package },
  { key: "profiles", label: "接口方案", icon: Layers },
  { key: "versions", label: "接口版本", icon: History },
  { key: "external", label: "外部数据源", icon: Link2 },
  { key: "externalLiveSources", label: "外部直播源", icon: Link2 },
  { key: "settings", label: "设置", icon: Settings },
] as const;

type AuthState = "checking" | "anon" | "authed";
type PageKey = (typeof NAV_ITEMS)[number]["key"];

/** hash 路由：`#/<page>[/<param>][/<mode>]`；`#/parse` 是外部数据源「从地址解析」入口 */
interface RouteInfo {
  page: PageKey;
  param?: string;
  mode?: "view" | "edit";
}
function parseHash(): RouteInfo {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const [first, second, third] = raw.split("/");
  if (first === "parse") return { page: "external", param: "parse" };
  // 旧「频道管理」路由兼容：直接落到拆分后的「直播分组」页
  if (first === "lives") return { page: "liveGroups" };
  if (first === "external-live") return { page: "externalLiveSources", param: second };
  // 频道组详情：`#/liveGroups/:id`=查看态，`#/liveGroups/:id/edit`=编辑态
  if (first === "liveGroups" && second && /^\d+$/.test(second)) {
    return { page: "liveGroups", param: second, mode: third === "edit" ? "edit" : "view" };
  }
  if (first && NAV_ITEMS.some((m) => m.key === first)) {
    return { page: first as PageKey, ...(second ? { param: second } : {}) };
  }
  return { page: "overview" };
}
function routePath(key: PageKey): string {
  return `#/${key}`;
}

/** 可展开收起的一级组：caption 为组名，keys 为二级项 */
const NAV_GROUPS: Array<{ caption: string; icon: typeof Boxes; keys: PageKey[] }> = [
  {
    caption: "资源管理",
    icon: Boxes,
    keys: ["resourceSites", "sites", "liveGroups", "liveChannels", "parses", "flags", "wallpapers", "spiderJars"],
  },
  { caption: "配置管理", icon: FolderTree, keys: ["profiles", "versions", "liveSubscriptions", "external", "externalLiveSources"] },
];

/** 由当前路由生成面包屑：首页 › 分组 › 页面 › 实体名/子页 */
function buildCrumbs(route: RouteInfo, activeLabel: string, detailLabel: string | null): BreadcrumbItem[] {
  const crumbs: BreadcrumbItem[] = [{ label: "首页", href: "#/overview" }];
  const group = NAV_GROUPS.find((g) => g.keys.includes(route.page));
  if (group) crumbs.push({ label: group.caption }); // 分组无独立路由，仅作纯文本上下文

  const isExternalDetail = route.page === "external" && /^\d+$/.test(route.param ?? "");
  const isLiveDetail = route.page === "externalLiveSources" && !!route.param;
  const isGroupDetail = route.page === "liveGroups" && !!route.param;
  const isParse = route.page === "external" && route.param === "parse";
  if (isExternalDetail || isLiveDetail || isGroupDetail || isParse) {
    crumbs.push({ label: activeLabel, href: routePath(route.page) });
    crumbs.push(isParse ? { label: "从地址解析" } : { label: detailLabel ?? "详情" });
  } else {
    crumbs.push({ label: activeLabel });
  }
  return crumbs;
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [route, setRoute] = useState<RouteInfo>(() => parseHash());
  /** 详情页回传的实体名；路由变化时清空，避免残留上一个实体的名称 */
  const [detailLabel, setDetailLabel] = useState<string | null>(null);
  /** 改账密后跳回登录页的提示 */
  const [loginNotice, setLoginNotice] = useState("");
  // 各组折叠态：默认展开，避免初始时隐藏分组内页面
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    资源管理: true,
    配置管理: true,
  });
  /** 左下角账号菜单展开态 */
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  // 点击菜单外部或按 Esc 收起账号菜单
  useEffect(() => {
    if (!accountMenuOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setAccountMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [accountMenuOpen]);

  // hash 路由：URL 驱动页面；未知 hash 回退概览
  useEffect(() => {
    function sync() {
      setDetailLabel(null);
      if (window.location.hash === "#/lives") {
        window.history.replaceState(null, "", "#/liveGroups");
      }
      const next = parseHash();
      setRoute(next);
      if (next.page === "overview" && window.location.hash && window.location.hash !== "#/overview") {
        window.history.replaceState(null, "", "#/overview");
      }
    }
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  // 启动时探测登录态
  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => setAuth(res.ok ? "authed" : "anon"))
      .catch(() => setAuth("anon"));
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.hash = "#/overview";
    setAuth("anon");
  }

  /** 账密修改成功：旧会话已失效，登出并回登录页提示用新账密 */
  async function handleAccountSaved() {
    await fetch("/api/auth/logout", { method: "POST" });
    setLoginNotice("账号密码已更新，请用新账密重新登录");
    setAuth("anon");
  }

  if (auth === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner text="正在检查登录状态…" />
      </div>
    );
  }

  if (auth === "anon") {
    return (
      <Login
        notice={loginNotice}
        onLogin={() => {
          setLoginNotice("");
          setAuth("authed");
        }}
      />
    );
  }

  const active = NAV_ITEMS.find((m) => m.key === route.page)!;
  const crumbs = buildCrumbs(route, active.label, detailLabel);

  return (
    <div className="flex h-dvh overflow-hidden">
      {/* 固定窄侧栏（基调 A：白底 + 细分割线） */}
      <aside className="flex h-full w-52 shrink-0 flex-col border-r border-border bg-surface px-2.5 py-3.5">
        <div className="flex items-center gap-2 px-2 pb-3.5">
          <div className="flex size-7 items-center justify-center rounded-base bg-primary font-bold text-primary-foreground" style={{ fontFamily: "Space Grotesk, system-ui, sans-serif", fontSize: 11 }}>
            TV
          </div>
          <div className="text-sm font-bold">TVBox Hub</div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="主导航">
          {/* 概览：唯一平铺的一级页 */}
          {(() => {
            const item = NAV_ITEMS.find((m) => m.key === "overview")!;
            return (
              <a
                href={routePath(item.key)}
                className={cn(
                  "flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                  route.page === item.key && "bg-accent font-semibold text-accent-foreground",
                )}
              >
                <item.icon className="size-4 shrink-0" />
                {item.label}
              </a>
            );
          })()}

          {/* 两个一级组：点击展开/收起；子页激活而组收起时父级高亮 */}
          {NAV_GROUPS.map((group) => {
            const isOpen = openGroups[group.caption] ?? true;
            const containsActive = group.keys.includes(route.page);
            return (
              <div key={group.caption} className="mt-3 flex flex-col gap-0.5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenGroups((s) => ({ ...s, [group.caption]: !isOpen }))}
                  className={cn(
                    "flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                    containsActive && !isOpen && "bg-accent font-semibold text-accent-foreground",
                  )}
                >
                  <group.icon className="size-4 shrink-0" />
                  {group.caption}
                  <ChevronDown
                    className={cn("ml-auto size-4 shrink-0 transition-transform", !isOpen && "-rotate-90")}
                  />
                </button>
                {isOpen && (
                  <div className="ml-6 flex flex-col gap-0.5 border-l border-border pl-2.5">
                    {group.keys.map((key) => {
                      const item = NAV_ITEMS.find((m) => m.key === key)!;
                      return (
                        <a
                          key={item.key}
                          href={routePath(item.key)}
                          className={cn(
                            "flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                            route.page === item.key && "bg-accent font-semibold text-accent-foreground",
                          )}
                        >
                          <item.icon className="size-3.5 shrink-0" />
                          {item.label}
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {/* 接口文档（票 23）：服务端渲染的独立页面，新标签打开，不参与内部页面状态 */}
          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="mt-3 flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <BookOpen className="size-4 shrink-0" />
            接口文档
          </a>

        </nav>
        <div className="flex-1" />
        {/* 左下角账号信息：点击弹出菜单（设置 / 退出登录） */}
        <div className="relative" ref={accountMenuRef}>
          <button
            type="button"
            aria-label="账号菜单"
            aria-haspopup="menu"
            aria-expanded={accountMenuOpen}
            data-testid="account-menu-trigger"
            onClick={() => setAccountMenuOpen((v) => !v)}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-base border-t border-border px-2.5 pt-3 text-xs text-muted-foreground hover:bg-muted",
              accountMenuOpen && "bg-muted",
            )}
          >
            <div className="flex size-6 items-center justify-center rounded-full border border-border-strong bg-muted text-[11px] font-bold">
              A
            </div>
            admin
            <ChevronDown
              className={cn("ml-auto size-3.5 shrink-0 transition-transform", accountMenuOpen && "rotate-180")}
            />
          </button>
          {accountMenuOpen && (
            <div
              role="menu"
              className="absolute bottom-full left-0 right-0 z-50 mb-1 flex flex-col gap-0.5 rounded-base border border-border bg-surface p-1 shadow-lg"
            >
              <a
                role="menuitem"
                data-testid="menu-settings"
                href="#/settings"
                onClick={() => setAccountMenuOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-left text-sm hover:bg-muted",
                  route.page === "settings" ? "font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                <Settings className="size-4 shrink-0" />
                设置
              </a>
              <button
                type="button"
                role="menuitem"
                data-testid="menu-logout"
                onClick={() => {
                  setAccountMenuOpen(false);
                  void handleLogout();
                }}
                className="flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted"
              >
                <LogOut className="size-4 shrink-0" />
                退出登录
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* 主区：页头固定，仅内容区滚动 */}
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 flex-col items-start gap-1 border-b border-border bg-surface px-6 py-3">
          <Breadcrumb items={crumbs} />
          <h1 className="text-base font-bold tracking-tight">{active.label}</h1>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {route.page === "overview" && <Overview />}
          {route.page === "resourceSites" && <ResourceSites />}
          {route.page === "sites" && <Sites />}
          {route.page === "liveGroups" &&
            (route.param ? (
              <LiveGroupDetail
                id={route.param}
                mode={route.mode ?? "view"}
                onTitleChange={setDetailLabel}
              />
            ) : (
              <ChannelGroups />
            ))}
          {route.page === "liveChannels" && <LiveChannels />}
          {route.page === "liveSubscriptions" && <LiveSubscriptions />}
          {route.page === "parses" && <Parses />}
          {route.page === "flags" && <PoolPage kind="flags" />}
          {route.page === "wallpapers" && <PoolPage kind="wallpapers" />}
          {route.page === "spiderJars" && <PoolPage kind="spider-jars" />}
          {route.page === "profiles" && <Profiles />}
          {route.page === "external" && (
            <ExternalConfigs routeParam={route.param} onTitleChange={setDetailLabel} />
          )}
          {route.page === "externalLiveSources" &&
            (route.param ? (
              <ExternalLiveSourceDetail id={route.param} onTitleChange={setDetailLabel} />
            ) : (
              <ExternalLiveSources />
            ))}
          {route.page === "versions" && <Versions />}
          {route.page === "settings" && <SettingsPage onSaved={() => void handleAccountSaved()} />}
        </main>
      </div>
    </div>
  );
}
