import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useEffect, useState, type FormEvent } from "react";
import { notify, PageHeader } from "@/components/common";
import { UserCog } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface Account {
  username: string;
  usingDefaultPassword: boolean;
}

/**
 * 设置页：维护后台管理员账号密码。
 * 保存成功后由外层登出并跳登录页（账密变更使既有会话失效）。
 */
function SettingsPage({ onSaved }: { onSaved: () => void }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/settings/account")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((body: Account) => {
        setAccount(body);
        setUsername(body.username);
      })
      .catch(() => notify.error("加载账号信息失败"));
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const next: Record<string, string> = {};
    if (!currentPassword) next.currentPassword = "请输入当前密码";
    const trimmed = username.trim();
    if (trimmed.length < 1 || trimmed.length > 32) next.username = "用户名须为 1~32 个字符";
    if (password.length < 8) next.password = "新密码至少 8 位";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/settings/account", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, username: trimmed, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify.error(body.error ?? `保存失败（HTTP ${res.status}）`);
        return;
      }
      notify.success("账号密码已更新，请用新账密重新登录");
      onSaved();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <PageHeader title="设置" description="维护后台管理员账号密码" />
      <Separator />
      <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:gap-12">
        <aside className="top-0 lg:sticky lg:w-1/5">
          <nav className="flex gap-1 overflow-x-auto py-1 lg:flex-col lg:overflow-visible">
            <a
              href="#/settings"
              aria-current="page"
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "shrink-0 justify-start bg-muted hover:bg-accent",
              )}
            >
              <UserCog />
              账号
            </a>
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-col gap-0.5">
            <h3 className="text-lg font-medium">账号</h3>
            <p className="text-sm text-muted-foreground">
              修改后台登录用户名与密码；保存后当前会话失效，需用新账密重新登录。
            </p>
          </div>
          <Separator />
          <div className="flex max-w-xl flex-col gap-5">
            {account?.usingDefaultPassword && (
              <Alert variant="warning">
                <AlertDescription>当前仍是默认密码，建议尽快修改。</AlertDescription>
              </Alert>
            )}
            <form onSubmit={handleSubmit} autoComplete="off">
              <FieldGroup>
                <Field data-invalid={!!errors.currentPassword}>
                  <FieldLabel htmlFor="settings-current-password">当前密码</FieldLabel>
                  <Input
                    id="settings-current-password"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    aria-invalid={!!errors.currentPassword}
                    aria-describedby={
                      errors.currentPassword ? "settings-current-password-error" : undefined
                    }
                  />
                  {errors.currentPassword && (
                    <FieldError id="settings-current-password-error">
                      {errors.currentPassword}
                    </FieldError>
                  )}
                </Field>
                <Field data-invalid={!!errors.username}>
                  <FieldLabel htmlFor="settings-username">新用户名</FieldLabel>
                  <Input
                    id="settings-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    aria-invalid={!!errors.username}
                    aria-describedby={
                      errors.username
                        ? "settings-username-description settings-username-error"
                        : "settings-username-description"
                    }
                  />
                  <FieldDescription id="settings-username-description">
                    1~32 个字符。
                  </FieldDescription>
                  {errors.username && (
                    <FieldError id="settings-username-error">{errors.username}</FieldError>
                  )}
                </Field>
                <Field data-invalid={!!errors.password}>
                  <FieldLabel htmlFor="settings-password">新密码</FieldLabel>
                  <Input
                    id="settings-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={!!errors.password}
                    aria-describedby={
                      errors.password
                        ? "settings-password-description settings-password-error"
                        : "settings-password-description"
                    }
                  />
                  <FieldDescription id="settings-password-description">
                    至少 8 位。
                  </FieldDescription>
                  {errors.password && (
                    <FieldError id="settings-password-error">{errors.password}</FieldError>
                  )}
                </Field>
                <Button type="submit" disabled={submitting} className="w-fit">
                  {submitting && <Spinner className="py-0" />}
                  保存
                </Button>
              </FieldGroup>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Settings(props: ComponentProps<typeof SettingsPage>) {
  return (
    <PageShell>
      <SettingsPage {...props} />
    </PageShell>
  );
}
