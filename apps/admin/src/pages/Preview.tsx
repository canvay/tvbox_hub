import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Info, RefreshCw } from "lucide-react";
import type { TvboxRepoConfig } from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface ProfileListItem {
  id: number;
  name: string;
  slug: string;
}

/** 配置预览：选择方案，展示其输出 JSON 与填入地址（票 15：方案选择器） */
export default function Preview() {
  const [profiles, setProfiles] = useState<ProfileListItem[]>([]);
  /** "default" = 默认方案（固定地址），其余为方案 id */
  const [selected, setSelected] = useState<string>("default");
  const [config, setConfig] = useState<TvboxRepoConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentProfile = profiles.find((p) => String(p.id) === selected) ?? null;

  /** 当前选中方案的输出地址（展示/复制用） */
  const configUrl =
    currentProfile && currentProfile.slug !== "default"
      ? `${window.location.origin}/api/config/p/${currentProfile.slug}.json`
      : `${window.location.origin}/api/config/repo.json`;

  /** 当前选中方案的输出路径（本页同源拉取用） */
  const configPath =
    currentProfile && currentProfile.slug !== "default"
      ? `/api/config/p/${currentProfile.slug}.json`
      : "/api/config/repo.json";

  const loadProfiles = useCallback(async () => {
    const res = await fetch("/api/profiles");
    if (!res.ok) return;
    const body = (await res.json()) as { items: ProfileListItem[] };
    setProfiles(body.items);
    // 当前选中方案被删时回落到默认方案
    setSelected((prev) =>
      prev === "default" || body.items.some((p) => String(p.id) === prev)
        ? prev
        : "default",
    );
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(configPath);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setConfig((await res.json()) as TvboxRepoConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [configPath]);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyUrl() {
    await navigator.clipboard.writeText(configUrl);
    toast.success("地址已复制，粘贴到 TVBox 配置即可");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>配置预览</CardTitle>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void load()}>
            <RefreshCw />
            刷新
          </Button>
          <Button onClick={() => void copyUrl()}>
            <Copy />
            复制配置地址
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5 md:w-72">
          <Label htmlFor="preview-profile">选择方案</Label>
          <Select value={selected} onValueChange={setSelected}>
            <SelectTrigger id="preview-profile">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">默认方案（repo.json）</SelectItem>
              {profiles
                .filter((p) => p.slug !== "default")
                .map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name}（p/{p.slug}.json）
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <Alert variant="info">
          <Info />
          <AlertDescription>
            把下面的地址填入 TVBox（设置 → 配置地址），后台调整方案成员后电视端即时生效
          </AlertDescription>
        </Alert>
        <code className="block rounded-base bg-muted px-3 py-2 font-mono text-xs break-all">
          {configUrl}
        </code>
        {error && (
          <Alert variant="danger">
            <Info />
            <AlertDescription>加载失败：{error}</AlertDescription>
          </Alert>
        )}
        {loading && !config && <p className="text-sm text-muted-foreground">加载中…</p>}
        {config && (
          <>
            <p className="text-sm text-muted-foreground">
              当前 {config.sites.length} 个站点、{config.lives.length} 个直播组、
              {config.parses.length} 个解析器
            </p>
            <pre
              data-testid="config-json"
              className="max-h-[30rem] overflow-auto rounded-base bg-muted p-4 font-mono text-xs leading-relaxed"
            >
              {JSON.stringify(config, null, 2)}
            </pre>
          </>
        )}
      </CardContent>
    </Card>
  );
}
