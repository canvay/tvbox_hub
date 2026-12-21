import type { ReactNode } from "react";
import { ArrowLeft, Lock, Plus, Trash2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { StateEmpty } from "./states";

export type MasterDetailNavItem = {
  id: number;
  title: string;
  subtitle: string;
  /** 锁定项（如默认方案）：显示锁图标且不提供删除 */
  locked?: boolean;
};

export type MasterDetailLayoutProps = {
  /** 左列标题（页面 h1）与空态标题 */
  title: string;
  icon: LucideIcon;
  createLabel: string;
  onCreate: () => void;
  items: MasterDetailNavItem[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onDelete?: (id: number) => void;
  emptyListDescription: string;
  /** 是否有选中详情；false 时右侧显示占位空态 */
  hasDetail: boolean;
  detailTitle: ReactNode;
  detailBadge?: ReactNode;
  detailActions?: ReactNode;
  /** 移动端是否显示覆盖式详情面板 */
  mobilePaneOpen: boolean;
  onMobileBack: () => void;
  backAriaLabel: string;
  emptyDescription: string;
  children: ReactNode;
};

/**
 * chats 式主从布局：左侧可键盘操作的列表 + 右侧详情/编辑面板（移动端覆盖全屏）。
 * 供接口方案页与直播方案页共用，见 ADR-0014。
 */
export function MasterDetailLayout({
  title,
  icon: TitleIcon,
  createLabel,
  onCreate,
  items,
  selectedId,
  onSelect,
  onDelete,
  emptyListDescription,
  hasDetail,
  detailTitle,
  detailBadge,
  detailActions,
  mobilePaneOpen,
  onMobileBack,
  backAriaLabel,
  emptyDescription,
  children,
}: MasterDetailLayoutProps) {
  return (
    <section className="relative flex h-full min-h-0 gap-6">
      {/* 左列：列表 */}
      <div className="flex w-full flex-col gap-2 sm:w-56 lg:w-72">
        <div className="flex items-center justify-between py-2">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold">{title}</h1>
            <TitleIcon size={20} className="text-muted-foreground" />
          </div>
          <Button
            size="icon"
            variant="ghost"
            aria-label={createLabel}
            className="rounded-lg"
            onClick={onCreate}
          >
            <Plus className="stroke-muted-foreground" />
          </Button>
        </div>
        <ScrollArea className="-mx-3 h-full overflow-scroll p-3">
          {items.length === 0 ? (
            <StateEmpty description={emptyListDescription} />
          ) : (
            <ul className="divide-y divide-border">
              {items.map((item) => {
                const selected = item.id === selectedId;
                return (
                  <li
                    key={item.id}
                    className={cn(
                      "group flex items-center justify-between gap-2 rounded-md text-start text-sm hover:bg-accent hover:text-accent-foreground focus-within:bg-accent focus-within:text-accent-foreground",
                      selected && "sm:bg-muted",
                    )}
                  >
                    <button
                      type="button"
                      aria-current={selected ? "true" : undefined}
                      className="flex min-w-0 flex-1 cursor-pointer flex-col items-start rounded-md px-2 py-2 text-start focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                      onClick={() => onSelect(item.id)}
                    >
                      <span className="flex w-full min-w-0 items-center gap-1.5 font-medium">
                        <span className="truncate">{item.title}</span>
                        {item.locked && <Lock className="size-3.5 shrink-0 text-subtle" />}
                      </span>
                      <span className="w-full truncate font-mono text-xs text-subtle">
                        {item.subtitle}
                      </span>
                    </button>
                    {onDelete && !item.locked && (
                      <div className="flex shrink-0 items-center gap-1 pr-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
                        <Button variant="link-danger" size="sm" onClick={() => onDelete(item.id)}>
                          <Trash2 />
                          删除
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>
      </div>

      {/* 右面板：详情/编辑；移动端覆盖全屏 */}
      {hasDetail ? (
        <div
          className={cn(
            "absolute inset-0 start-full z-overlay hidden w-full flex-1 flex-col border bg-background shadow-xs sm:static sm:z-auto sm:flex sm:rounded-md",
            mobilePaneOpen && "inset-s-0 flex",
          )}
        >
          <div className="flex flex-none items-center justify-between gap-2 bg-card p-4 shadow-sm sm:rounded-t-md">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                size="icon"
                variant="ghost"
                className="-ms-2 sm:hidden"
                aria-label={backAriaLabel}
                onClick={onMobileBack}
              >
                <ArrowLeft />
              </Button>
              <div className="flex min-w-0 items-center gap-2 text-base font-semibold">
                <span className="truncate">{detailTitle}</span>
                {detailBadge}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">{detailActions}</div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        </div>
      ) : (
        <div className="absolute inset-0 start-full z-overlay hidden w-full flex-1 flex-col justify-center rounded-md border bg-card shadow-xs sm:static sm:z-auto sm:flex">
          <div className="flex flex-col items-center gap-6">
            <div className="flex size-16 items-center justify-center rounded-full border-2 border-border">
              <TitleIcon className="size-8 text-muted-foreground" />
            </div>
            <div className="flex flex-col gap-2 text-center">
              <h2 className="text-xl font-semibold">{title}</h2>
              <p className="text-sm text-muted-foreground">{emptyDescription}</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
