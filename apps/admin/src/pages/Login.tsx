import { useEffect, useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

/** 登录页：受控表单 + 必填校验（错误内联显示，避免 toast 瞬时消失） */
export default function Login({ onLogin, notice }: { onLogin: () => void; notice?: string }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ username?: string; password?: string; submit?: string }>(
    {},
  );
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
    if (submitting) return;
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
          <form onSubmit={handleSubmit} autoComplete="off">
            <FieldGroup>
              <Field data-invalid={!!errors.username}>
                <FieldLabel htmlFor="login-username">用户名</FieldLabel>
                <Input
                  id="login-username"
                  placeholder="用户名"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  aria-invalid={!!errors.username}
                  aria-describedby={errors.username ? "login-username-error" : undefined}
                />
                {errors.username && (
                  <FieldError id="login-username-error">{errors.username}</FieldError>
                )}
              </Field>
              <Field data-invalid={!!errors.password}>
                <FieldLabel htmlFor="login-password">密码</FieldLabel>
                <Input
                  id="login-password"
                  type="password"
                  placeholder="密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? "login-password-error" : undefined}
                />
                {errors.password && (
                  <FieldError id="login-password-error">{errors.password}</FieldError>
                )}
              </Field>
              {errors.submit && <FieldError>{errors.submit}</FieldError>}
              <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                {submitting && <Spinner className="py-0" />}
                登录
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
