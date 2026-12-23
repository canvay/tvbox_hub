import { useEffect, useState } from "react";
import type { DataSource, SourceRefType } from "@tvbox-hub/shared";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatSource,
  IMPORT_PREFIX,
  IMPORT_WITHOUT_REF,
  MANUAL_VALUE,
  UNSET_VALUE,
} from "./data-identity-utils";

/**
 * 数据身份的展示与编辑控件；取值转换见 data-identity-utils.ts，列表列见 data-identity-columns.tsx。
 */

/** 列表「来源」单元格：存量数据留空显示 `-`（text-muted-foreground），不显示成手动添加，也不加悬停提示 */
export function SourceCell({ source }: { source: DataSource | null | undefined }) {
  const text = formatSource(source);
  return text === "-" ? (
    <span className="text-muted-foreground">-</span>
  ) : (
    <span className="block truncate">{text}</span>
  );
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** 列表用的短时间：MM-DD HH:mm */
function shortTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 悬停提示里的完整时间 */
function fullTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", { hour12: false });
}

/**
 * 时间单元格：列表只显示更新时间（短时间 MM-DD HH:mm，悬停为完整时间，不用相对时间）；
 * 详情等审计场景可传 showCreated 同时查看添加时间。
 */
type TimestampsCellProps =
  | { updatedAt: string; createdAt?: string; showCreated?: false }
  | { updatedAt: string; createdAt: string; showCreated: true };

export function TimestampsCell({ updatedAt, ...rest }: TimestampsCellProps) {
  if (!rest.showCreated) {
    return (
      <span
        className="text-xs whitespace-nowrap text-muted-foreground tabular-nums"
        title={fullTime(updatedAt)}
      >
        {shortTime(updatedAt)}
      </span>
    );
  }
  return (
    <div
      className="flex flex-col leading-tight text-xs whitespace-nowrap text-muted-foreground tabular-nums"
      title={`添加：${fullTime(rest.createdAt)}\n更新：${fullTime(updatedAt)}`}
    >
      <span>添加 {shortTime(rest.createdAt)}</span>
      <span>更新 {shortTime(updatedAt)}</span>
    </div>
  );
}

interface ExternalOption {
  id: number;
  name: string;
}

/** 可作为导入来源的外部源：外部数据源与外部直播源 */
function useSourceOptions() {
  const [configs, setConfigs] = useState<ExternalOption[]>([]);
  const [liveSources, setLiveSources] = useState<ExternalOption[]>([]);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [configRes, liveRes] = await Promise.all([
          fetch("/api/external-configs"),
          fetch("/api/external-live-sources"),
        ]);
        if (!active) return;
        if (configRes.ok) {
          setConfigs(((await configRes.json()) as { items: ExternalOption[] }).items ?? []);
        }
        if (liveRes.ok) {
          setLiveSources(((await liveRes.json()) as { items: ExternalOption[] }).items ?? []);
        }
      } catch {
        // 外部源列表加载失败时仍可选手动添加
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  return { configs, liveSources };
}

/**
 * 编辑表单里的「来源」下拉：手动添加，或某个外部数据源 / 外部直播源（记为从它导入）。
 * allowUnset 为真时多一项「未记录」，用于存量数据；新建表单不提供这一项。
 */
export function SourceField({
  id,
  label = "来源",
  value,
  onChange,
  allowUnset = false,
  exclude,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  allowUnset?: boolean;
  /** 不作为可选项出现的外部源（编辑外部直播源时排除它自己） */
  exclude?: { type: SourceRefType; id: number };
}) {
  const { configs, liveSources } = useSourceOptions();
  const visibleConfigs =
    exclude?.type === "external-config"
      ? configs.filter((config) => config.id !== exclude.id)
      : configs;
  const visibleLiveSources =
    exclude?.type === "external-live-source"
      ? liveSources.filter((source) => source.id !== exclude.id)
      : liveSources;
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {allowUnset && <SelectItem value={UNSET_VALUE}>未记录</SelectItem>}
          <SelectItem value={MANUAL_VALUE}>手动添加</SelectItem>
          {value === IMPORT_WITHOUT_REF && (
            <SelectItem value={IMPORT_WITHOUT_REF}>导入（未记录外部源）</SelectItem>
          )}
          {visibleConfigs.length > 0 && (
            <SelectGroup>
              <SelectLabel>外部数据源</SelectLabel>
              {visibleConfigs.map((config) => (
                <SelectItem key={config.id} value={`${IMPORT_PREFIX}external-config:${config.id}`}>
                  导入 · {config.name}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          {visibleLiveSources.length > 0 && (
            <SelectGroup>
              <SelectLabel>外部直播源</SelectLabel>
              {visibleLiveSources.map((source) => (
                <SelectItem
                  key={source.id}
                  value={`${IMPORT_PREFIX}external-live-source:${source.id}`}
                >
                  导入 · {source.name}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
        </SelectContent>
      </Select>
    </Field>
  );
}
