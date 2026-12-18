import type { ComponentProps } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { useEffect, useState, type FormEvent } from "react";
import { notify, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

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
      <PageHeader title="账号设置" description="维护后台管理员账号密码" />
      <Card className="max-w-xl">
        <CardContent className="flex flex-col gap-5">
        {account?.usingDefaultPassword && (
          <p className="rounded-base border border-warning bg-warning-soft px-3 py-2 text-xs text-warning">
            当前仍是默认密码，建议尽快修改。
          </p>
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
                aria-label="当前密码"
                aria-invalid={!!errors.currentPassword}
              />
              {errors.currentPassword && <FieldError>{errors.currentPassword}</FieldError>}
            </Field>
            <Field data-invalid={!!errors.username}>
              <FieldLabel htmlFor="settings-username">新用户名</FieldLabel>
              <Input
                id="settings-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                aria-label="新用户名"
                aria-invalid={!!errors.username}
              />
              <FieldDescription>1~32 个字符。</FieldDescription>
              {errors.username && <FieldError>{errors.username}</FieldError>}
            </Field>
            <Field data-invalid={!!errors.password}>
              <FieldLabel htmlFor="settings-password">新密码</FieldLabel>
              <Input
                id="settings-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-label="新密码"
                aria-invalid={!!errors.password}
              />
              <FieldDescription>至少 8 位。</FieldDescription>
              {errors.password && <FieldError>{errors.password}</FieldError>}
            </Field>
            <Button type="submit" disabled={submitting} className="w-fit">
              {submitting && <Spinner className="py-0" />}
              保存
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
      </Card>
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
