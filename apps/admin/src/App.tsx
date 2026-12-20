import { useEffect, useState } from "react";
import Login from "./pages/Login";
import Overview from "./pages/Overview";
import ResourceSites from "./pages/ResourceSites";
import Sites from "./pages/Sites";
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
import { Spinner } from "@/components/ui/spinner";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AuthActionsProvider } from "@/components/layout/auth-actions";
import { LayoutProvider } from "@/context/layout-provider";
import { SearchProvider } from "@/context/search-provider";
import { getCookie } from "@/lib/cookies";

type AuthState = "checking" | "anon" | "authed";

const PAGE_KEYS = [
  "overview",
  "resourceSites",
  "sites",
  "liveGroups",
  "liveChannels",
  "liveSubscriptions",
  "parses",
  "wallpapers",
  "spiderJars",
  "profiles",
  "external",
  "externalLiveSources",
  "settings",
] as const;

type PageKey = (typeof PAGE_KEYS)[number];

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
  // 旧「Flags」独立页路由兼容：落到「视频解析」页的解析标记 Tab
  if (first === "flags") return { page: "parses", param: "flags" };
  // 旧「频道管理」路由兼容：直接落到拆分后的「直播分组」页
  if (first === "lives") return { page: "liveGroups" };
  if (first === "external-live") return { page: "externalLiveSources", param: second };
  // 频道组详情：`#/liveGroups/:id`=查看态，`#/liveGroups/:id/edit`=编辑态
  if (first === "liveGroups" && second && /^\d+$/.test(second)) {
    return { page: "liveGroups", param: second, mode: third === "edit" ? "edit" : "view" };
  }
  if (first && PAGE_KEYS.some((key) => key === first)) {
    return { page: first as PageKey, ...(second ? { param: second } : {}) };
  }
  return { page: "overview" };
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [route, setRoute] = useState<RouteInfo>(() => parseHash());
  /** 改账密后跳回登录页的提示 */
  const [loginNotice, setLoginNotice] = useState("");

  // hash 路由：URL 驱动页面；未知 hash 回退概览
  useEffect(() => {
    function sync() {
      if (window.location.hash === "#/lives") {
        window.history.replaceState(null, "", "#/liveGroups");
      }
      const next = parseHash();
      setRoute(next);
      if (
        next.page === "overview" &&
        window.location.hash &&
        window.location.hash !== "#/overview"
      ) {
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

  return (
    <TooltipProvider>
      <AuthActionsProvider logout={handleLogout}>
        <SearchProvider>
          <LayoutProvider>
            <SidebarProvider defaultOpen={getCookie("sidebar_state") !== "false"}>
              <AppSidebar />
              <SidebarInset className="@container/content h-svh overflow-y-auto">
                {route.page === "overview" && <Overview />}
                {route.page === "resourceSites" && <ResourceSites />}
                {route.page === "sites" && <Sites />}
                {route.page === "liveGroups" &&
                  (route.param ? (
                    <LiveGroupDetail
                      id={route.param}
                      mode={route.mode ?? "view"}
                      onTitleChange={() => {}}
                    />
                  ) : (
                    <ChannelGroups />
                  ))}
                {route.page === "liveChannels" && <LiveChannels />}
                {route.page === "liveSubscriptions" && (
                  <LiveSubscriptions initialId={route.param} />
                )}
                {route.page === "parses" && (
                  <Parses initialTab={route.param === "flags" ? "flags" : "parses"} />
                )}
                {route.page === "wallpapers" && <PoolPage kind="wallpapers" />}
                {route.page === "spiderJars" && <PoolPage kind="spider-jars" />}
                {route.page === "profiles" && <Profiles />}
                {route.page === "external" && (
                  <ExternalConfigs routeParam={route.param} onTitleChange={() => {}} />
                )}
                {route.page === "externalLiveSources" &&
                  (route.param ? (
                    <ExternalLiveSourceDetail id={route.param} onTitleChange={() => {}} />
                  ) : (
                    <ExternalLiveSources />
                  ))}
                {route.page === "settings" && (
                  <SettingsPage onSaved={() => void handleAccountSaved()} />
                )}
              </SidebarInset>
            </SidebarProvider>
          </LayoutProvider>
        </SearchProvider>
      </AuthActionsProvider>
    </TooltipProvider>
  );
}
