import { useEffect, useRef, type ReactNode } from "react";
import LoadingBar, { type LoadingBarRef } from "react-top-loading-bar";

/**
 * 顶部加载进度条，行为对齐 shadcn-admin 的 NavigationProgress。
 *
 * 本项目使用 hash 路由且各页面自行通过 fetch 拉取数据，没有 TanStack Router 的
 * pending 状态可用。这里用一个计数器包裹全局 fetch：有请求在途时持续展示进度条，
 * 所有请求结束后收起。页面内容加载无需改动即可自动获得进度反馈。
 */
export function NavigationProgress({ children }: { children: ReactNode }) {
  const ref = useRef<LoadingBarRef>(null);
  /** 在途请求数：大于 0 表示有内容正在加载 */
  const pending = useRef(0);

  useEffect(() => {
    const nativeFetch = window.fetch;
    window.fetch = (...args: Parameters<typeof fetch>) => {
      if (pending.current === 0) ref.current?.continuousStart();
      pending.current += 1;
      return nativeFetch(...args).finally(() => {
        pending.current -= 1;
        if (pending.current === 0) ref.current?.complete();
      });
    };
    return () => {
      window.fetch = nativeFetch;
    };
  }, []);

  return (
    <>
      <LoadingBar
        color="var(--muted-foreground)"
        ref={ref}
        shadow
        height={2}
      />
      {children}
    </>
  );
}
