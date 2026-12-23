import type { DataSource, DataSourceInput, SourceRefType } from "@tvbox-hub/shared";

/**
 * 数据身份的表单取值约定：来源在表单里用一个字符串表示，保存时转成接口的 source 入参。
 * 来源分三种：手动添加、导入 · {外部源名}、留空（存量数据，显示 `-` 且不带悬停提示）。
 */

/** 表单取值（Select 的 item 值不能为空串，所以「未记录」用显式标记） */
export const UNSET_VALUE = "unset";
export const MANUAL_VALUE = "manual";
export const IMPORT_PREFIX = "import:";
/** 导入但没有对应外部源（粘贴直播 txt 导入的历史条目） */
export const IMPORT_WITHOUT_REF = `${IMPORT_PREFIX}none`;

/** 列表「来源」单元格的文字（空值统一为 ASCII `-`，与备注列原空值横线一致） */
export function formatSource(source: DataSource | null | undefined): string {
  if (!source) return "-";
  if (source.kind === "manual") return "手动添加";
  return source.name ? `导入 · ${source.name}` : "导入";
}

/** 来源在表单里的取值："" 未记录、"manual" 手动添加、"import:<外部源标识>" 从该外部源导入 */
export function sourceToFormValue(source: DataSource | null | undefined): string {
  if (!source) return UNSET_VALUE;
  if (source.kind === "manual") return MANUAL_VALUE;
  return source.ref ? `${IMPORT_PREFIX}${source.ref}` : IMPORT_WITHOUT_REF;
}

/** 表单取值 → 接口的 source 入参 */
export function formValueToSource(value: string): DataSourceInput {
  if (value === UNSET_VALUE) return null;
  if (value === MANUAL_VALUE) return "manual";
  const ref = value.slice(IMPORT_PREFIX.length);
  const separator = ref.indexOf(":");
  return {
    type: ref.slice(0, separator) as SourceRefType,
    id: Number(ref.slice(separator + 1)),
  };
}

/**
 * 保存时写进请求体的 source：来源没有改动就不带这个字段（服务端对省略的 source 保持原值）。
 * 新建表单没有初始来源，所以总会带上。
 */
export function sourcePatch(
  initial: DataSource | null | undefined,
  next: string,
): { source?: DataSourceInput } {
  return next === sourceToFormValue(initial) ? {} : { source: formValueToSource(next) };
}
