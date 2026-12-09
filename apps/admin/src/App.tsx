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
  Settings2,
} from "lucide-react";
import type { PingResponse } from "@tvbox-hub/shared";
import Login from "./pages/Login";
import Sites from "./pages/Sites";
import Preview from "./pages/Preview";
import Versions from "./pages/Versions";
import Lives from "./pages/Lives";
import Parses from "./pages/Parses";
import Profiles from "./pages/ConfigManagement";
import SettingsPools from "./pages/SettingsPools";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  { key: "profiles", label: "配置管理", icon: Layers },
  { key: "versions", label: "配置版本", icon: History },
] as const;

type AuthState = "checking" | "anon" | "authed";
type PageKey = (typeof NAV_ITEMS)[number]["key"];

interface PingState {
  loading: boolean;
  data?: PingResponse;
  error?: string;
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [page, setPage] = useState<PageKey>("overview");
  const [ping, setPing] = useState<PingState>({ loading: true });

  // 启动时探测登录态；ping 状态只在已登录时拉取
  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => setAuth(res.ok ? "authed" : "anon"))
      .catch(() => setAuth("anon"));
  }, []);

  useEffect(() => {
    if (auth !== "authed") return;
    setPing({ loading: true });
    fetch("/api/ping")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<PingResponse>;
      })
      .then((data) => setPing({ loading: false, data }))
      .catch((err: unknown) =>
        setPing({
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
  }, [auth]);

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
          {NAV_ITEMS.map((item) => (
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
          ))}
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
          {page === "overview" && (
            <Card className="max-w-md">
              <CardHeader>
                <CardTitle>服务端状态</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                {ping.loading && <Spinner />}
                {!ping.loading && ping.data && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      连接状态：<Badge variant="ok">正常</Badge>
                    </div>
                    <p className="text-muted-foreground">
                      服务端时间：{new Date(ping.data.serverTime).toLocaleString("zh-CN")}
                    </p>
                  </div>
                )}
                {!ping.loading && ping.error && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      连接状态：<Badge variant="danger">异常</Badge>
                    </div>
                    <p className="text-danger">{ping.error}</p>
                    <p className="text-muted-foreground">
                      请确认服务端已启动（默认 http://localhost:3100）
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          {page === "sites" && <Sites />}
          {page === "preview" && <Preview />}
          {page === "lives" && <Lives />}
          {page === "parses" && <Parses />}
          {page === "settings" && <SettingsPools />}
          {page === "profiles" && <Profiles />}
          {page === "versions" && <Versions />}
        </main>
      </div>
    </div>
  );
}
