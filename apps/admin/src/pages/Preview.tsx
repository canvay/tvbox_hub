import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, RefreshCw } from "lucide-react";
import type { TvboxRepoConfig } from "@tvbox-hub/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Info } from "lucide-react";

/**
 * 配置预览：展示当前将输出给 TVBox 的单仓配置 JSON 与填入地址。
 * 方案选择器在票 15 叠加。
 */
export default function Preview() {
  const [config, setConfig] = useState<TvboxRepoConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const configUrl = `${window.location.origin}/api/config/repo.json`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/config/repo.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setConfig((await res.json()) as TvboxRepoConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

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
