import { useEffect, useState } from "react";
import {
  LogOut,
  MonitorPlay,
  Database,
  Eye,
  Tv,
  Puzzle,
  History,
  Layers,
  Link2,
  FolderTree,
  Settings2,
  BookOpen,
  ChevronDown,
} from "lucide-react";
import Login from "./pages/Login";
import Overview from "./pages/Overview";
import Sites from "./pages/Sites";
import Preview from "./pages/Preview";
import Versions from "./pages/Versions";
import Lives from "./pages/Lives";
import Parses from "./pages/Parses";
import Profiles from "./pages/Profiles";
import ExternalConfigs from "./pages/ExternalConfigs";
import SettingsPools from "./pages/SettingsPools";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** 后台导航：票 09/10/06/13/14 逐步填充直播源、解析器、配置版本、方案页 */
const NAV_ITEMS = [
  { key: "overview", label: "概览", icon: MonitorPlay },
  { key: "sites", label: "站点管理", icon: Database },
  { key: "preview", label: "配置预览", icon: Eye },
  { key: "lives", label: "直播源", icon: Tv },
  { key: "parses", label: "解析器", icon: Puzzle },
  { key: "settings", label: "配置设置", icon: Settings2 },
  { key: "profiles", label: "配置方案", icon: Layers },
  { key: "external", label: "外部配置源", icon: Link2 },
  { key: "versions", label: "配置版本", icon: History },
] as const;

type AuthState = "checking" | "anon" | "authed";
type PageKey = (typeof NAV_ITEMS)[number]["key"];

/** 一级导航项（「配置」为可展开收起的父级，其子页作为二级缩进显示） */
const TOP_LEVEL_KEYS: PageKey[] = ["overview", "sites", "lives", "parses"];
const CONFIG_GROUP = {
  key: "config" as const,
  label: "配置管理",
  icon: FolderTree,
  children: ["preview", "settings", "profiles", "external", "versions"] as PageKey[],
};

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [page, setPage] = useState<PageKey>("overview");
  // 「配置」分组的折叠态；默认展开，避免初始时隐藏分组内页面
  const [configOpen, setConfigOpen] = useState(true);

  // 启动时探测登录态
  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => setAuth(res.ok ? "authed" : "anon"))
      .catch(() => setAuth("anon"));
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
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
    return <Login onLogin={() => setAuth("authed")} />;
  }

  const active = NAV_ITEMS.find((m) => m.key === page)!;

  return (
    <div className="flex min-h-screen">
      {/* 固定窄侧栏（基调 A：白底 + 细分割线） */}
      <aside className="flex w-52 shrink-0 flex-col border-r border-border bg-surface px-2.5 py-3.5">
        <div className="flex items-center gap-2 px-2 pb-3.5">
          <div className="flex size-7 items-center justify-center rounded-base bg-primary font-bold text-primary-foreground" style={{ fontFamily: "Space Grotesk, system-ui, sans-serif", fontSize: 11 }}>
            TV
          </div>
          <div className="text-sm font-bold">TVBox Hub</div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="主导航">
          {TOP_LEVEL_KEYS.map((key) => {
            const item = NAV_ITEMS.find((m) => m.key === key)!;
            return (
              <a
                key={item.key}
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  setPage(item.key);
                }}
                className={cn(
                  "flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                  page === item.key && "bg-accent font-semibold text-accent-foreground",
                )}
              >
                <item.icon className="size-4 shrink-0" />
                {item.label}
              </a>
            );
          })}

          {/* 一级「配置」：点击展开/收起二级菜单；子页激活时父级高亮 */}
          <button
            type="button"
            aria-expanded={configOpen}
            onClick={() => setConfigOpen((v) => !v)}
            className={cn(
              "flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
              CONFIG_GROUP.children.includes(page) && !configOpen && "bg-accent font-semibold text-accent-foreground",
            )}
          >
            <CONFIG_GROUP.icon className="size-4 shrink-0" />
            {CONFIG_GROUP.label}
            <ChevronDown
              className={cn("ml-auto size-4 shrink-0 transition-transform", !configOpen && "-rotate-90")}
            />
          </button>
          {configOpen && (
            <div className="ml-6 flex flex-col gap-0.5 border-l border-border pl-2.5">
              {CONFIG_GROUP.children.map((key) => {
                const item = NAV_ITEMS.find((m) => m.key === key)!;
                return (
                  <a
                    key={item.key}
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      setPage(item.key);
                    }}
                    className={cn(
                      "flex items-center gap-2.5 rounded-base px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                      page === item.key && "bg-accent font-semibold text-accent-foreground",
                    )}
                  >
                    <item.icon className="size-3.5 shrink-0" />
                    {item.label}
                  </a>
                );
              })}
            </div>
          )}
          {/* 接口文档（票 23）：服务端渲染的独立页面，新标签打开，不参与内部页面状态 */}
          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="mt-3 flex items-center gap-2.5 rounded-base border-t border-border px-2.5 pt-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <BookOpen className="size-4 shrink-0" />
            接口文档
          </a>
        </nav>
        <div className="flex-1" />
        <div className="flex items-center gap-2.5 border-t border-border px-2.5 pt-3 text-xs text-muted-foreground">
          <div className="flex size-6 items-center justify-center rounded-full border border-border-strong bg-muted text-[11px] font-bold">
            A
          </div>
          admin
        </div>
      </aside>

      {/* 主区：页头 + 内容 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-border bg-surface px-6 py-3">
          <h1 className="text-base font-bold tracking-tight">{active.label}</h1>
          <Button variant="secondary" onClick={() => void handleLogout()}>
            <LogOut />
            退出登录
          </Button>
        </header>
        <main className="flex-1 px-6 py-5">
          {page === "overview" && <Overview />}
          {page === "sites" && <Sites />}
          {page === "preview" && <Preview />}
          {page === "lives" && <Lives />}
          {page === "parses" && <Parses />}
          {page === "settings" && <SettingsPools />}
          {page === "profiles" && <Profiles />}
          {page === "external" && <ExternalConfigs />}
          {page === "versions" && <Versions />}
        </main>
      </div>
    </div>
  );
}
