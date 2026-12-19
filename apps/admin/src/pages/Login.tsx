import { useEffect, useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** 登录页：受控表单 + 必填校验（错误内联显示，避免 toast 瞬时消失） */
export default function Login({
  onLogin,
  notice,
}: {
  onLogin: () => void;
  notice?: string;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ username?: string; password?: string; submit?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [usingDefaultPassword, setUsingDefaultPassword] = useState(false);

  // 公开端点查询是否仍是默认口令；失败时静默不显示提示，不阻塞登录
  useEffect(() => {
    fetch("/api/auth/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { usingDefaultPassword?: boolean } | null) => {
        setUsingDefaultPassword(body?.usingDefaultPassword === true);
      })
      .catch(() => setUsingDefaultPassword(false));
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!username.trim()) next.username = "请输入用户名";
    if (!password) next.password = "请输入密码";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrors({ submit: body.error ?? `登录失败（HTTP ${res.status}）` });
        return;
      }
      onLogin();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm">
        <CardContent className="pt-6">
          <div className="mb-1 text-center text-xl font-bold tracking-tight">TVBox Hub</div>
          <p className="mb-6 text-center text-sm text-muted-foreground">请登录管理后台</p>
          {notice && (
            <Alert variant="success" className="mb-4" role="status">
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          )}
          {usingDefaultPassword && (
            <Alert variant="warning" className="mb-4">
              <AlertDescription>
                首次使用默认账号 <span className="font-semibold">admin</span> / 密码{" "}
                <span className="font-semibold">admin123</span>，登录后请到「设置」修改。
              </AlertDescription>
            </Alert>
          )}
          <form onSubmit={handleSubmit} autoComplete="off" className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-username">用户名</Label>
              <Input
                id="login-username"
                placeholder="用户名"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              {errors.username && <p className="text-xs text-danger">{errors.username}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-password">密码</Label>
              <Input
                id="login-password"
                type="password"
                placeholder="密码"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {errors.password && <p className="text-xs text-danger">{errors.password}</p>}
            </div>
            {errors.submit && (
              <p className="text-sm text-danger" role="alert">
                {errors.submit}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? "登录中…" : "登录"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
