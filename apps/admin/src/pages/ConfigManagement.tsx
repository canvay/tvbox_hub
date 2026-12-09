import { useState } from "react";
import Profiles from "./Profiles";
import ExternalConfigs from "./ExternalConfigs";
import { cn } from "@/lib/utils";

/**
 * 配置管理页（票 20）：两个分区——「我的方案」（原配置方案页整体迁入）
 * 与「外部配置源」（票 19 新建的导入源收藏夹）。
 */
const TABS = [
  { key: "profiles", label: "我的方案" },
  { key: "external", label: "外部配置源" },
] as const;

export default function ConfigManagement() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("profiles");
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="配置管理分区" className="flex gap-1 border-b border-border">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "-mb-px cursor-pointer rounded-t-base border-b-2 border-transparent px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              tab === t.key && "border-primary font-semibold text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "profiles" ? <Profiles /> : <ExternalConfigs />}
    </div>
  );
}
