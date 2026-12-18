import { createContext, useContext, type ReactNode } from "react";

type AuthActions = {
  logout: () => Promise<void>;
};

/** 默认实现供 Storybook / 独立使用；App 入口会覆盖为带登录态更新的实现。 */
const defaultActions: AuthActions = {
  logout: async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.reload();
  },
};

const AuthActionsContext = createContext<AuthActions>(defaultActions);

export function AuthActionsProvider({
  logout,
  children,
}: AuthActions & { children: ReactNode }) {
  return (
    <AuthActionsContext value={{ logout }}>{children}</AuthActionsContext>
  );
}

export function useAuthActions() {
  return useContext(AuthActionsContext);
}
