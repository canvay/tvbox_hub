import { eq } from "drizzle-orm";
import { SOURCE_REF_TYPES, type DataSource, type SourceRefType } from "@tvbox-hub/shared";
import type { AppDatabase } from "./db/index.js";
import { externalConfigs, externalLiveSources } from "./db/schema.js";

/**
 * 来源（#184）：每条数据的取得身份，区分管理员手动添加与从哪个外部源解析导入。
 * 库内为三列：source_type（manual / import）、source_ref（外部源标识）、
 * source_name（外部源展示名快照）。存量数据三列全空，不回填成手动添加。
 */

/** 带「来源」三列的行 */
export interface SourceRow {
  sourceType: string | null;
  sourceRef: string | null;
  sourceName: string | null;
}

/** 来源的落库形态 */
export interface SourceColumns {
  sourceType: "manual" | "import";
  sourceRef: string | null;
  sourceName: string | null;
}

/** 管理员手动添加 */
export const MANUAL_SOURCE: SourceColumns = {
  sourceType: "manual",
  sourceRef: null,
  sourceName: null,
};

/** 导入入口已确认的外部源（路由层按 id 读到记录后构造） */
export interface ExternalSourceRef {
  type: SourceRefType;
  id: number;
  name: string;
}

/** 从外部源解析导入；未指定外部源时（如粘贴直播 txt）标识与展示名为空 */
export function importedSource(ref: ExternalSourceRef | null): SourceColumns {
  if (!ref) return { sourceType: "import", sourceRef: null, sourceName: null };
  return { sourceType: "import", sourceRef: `${ref.type}:${ref.id}`, sourceName: ref.name };
}

/** 行 → API 形态；三列全空（存量）或取值未知时返回 null */
export function sourceToDto(row: SourceRow): DataSource | null {
  if (row.sourceType !== "manual" && row.sourceType !== "import") return null;
  return { kind: row.sourceType, ref: row.sourceRef, name: row.sourceName };
}

const SOURCE_INPUT_ERROR = "来源必须是「手动添加」、空，或指向一个存在的外部源";

/**
 * 新建条目的来源：请求体带 source 则按 resolveSourceInput 的规则解析，
 * 不带则记为管理员手动添加。
 */
export async function resolveSourceForCreate(
  db: AppDatabase["db"],
  raw: unknown,
): Promise<{ ok: true; value: SourceColumns } | { ok: false; error: string }> {
  if (raw === undefined) return { ok: true, value: MANUAL_SOURCE };
  const resolved = await resolveSourceInput(db, raw);
  // 新建不允许把来源清空成「存量未记录」
  if (!resolved.ok || resolved.value === null) return { ok: false, error: SOURCE_INPUT_ERROR };
  return { ok: true, value: resolved.value };
}

/**
 * 配置导入（POST /api/sites/import）的来源：必须指向一个存在的外部数据源。
 * 导入必须可追溯到来源，所以缺少或不合法一律拒绝。
 */
export async function resolveConfigImportSource(
  db: AppDatabase["db"],
  raw: unknown,
): Promise<{ ok: true; value: ExternalSourceRef } | { ok: false; error: string }> {
  const ref = raw && typeof raw === "object" ? (raw as { type?: unknown; id?: unknown }) : null;
  const id = ref?.id;
  if (ref?.type !== "external-config" || !Number.isInteger(id) || (id as number) <= 0) {
    return { ok: false, error: "导入必须指明来源外部数据源（source: { type, id }）" };
  }
  const external = await findExternalSource(db, "external-config", id as number);
  if (!external) return { ok: false, error: "来源指向的外部数据源不存在" };
  return { ok: true, value: external };
}

/** 来源三列的写入值；传 null 即清空来源（存量状态） */
export function sourceSet(value: SourceColumns | null): {
  sourceType: "manual" | "import" | null;
  sourceRef: string | null;
  sourceName: string | null;
} {
  return {
    sourceType: value?.sourceType ?? null,
    sourceRef: value?.sourceRef ?? null,
    sourceName: value?.sourceName ?? null,
  };
}

/**
 * 按 id 读取外部源记录；不存在返回 null。
 * 外部直播源与外部数据源同属「外部源」，但保存在不同的表里。
 */
export async function findExternalSource(
  db: AppDatabase["db"],
  type: SourceRefType,
  id: number,
): Promise<ExternalSourceRef | null> {
  const table = type === "external-config" ? externalConfigs : externalLiveSources;
  const [row] = await db
    .select({ id: table.id, name: table.name })
    .from(table)
    .where(eq(table.id, id));
  return row ? { type, id: row.id, name: row.name } : null;
}

/**
 * 校验并解析来源入参：null 清空来源；"manual" 记为手动添加；
 * { type, id } 记为从该外部源导入（外部源必须存在）。
 * 不接受其他取值。
 */
export async function resolveSourceInput(
  db: AppDatabase["db"],
  raw: unknown,
): Promise<{ ok: true; value: SourceColumns | null } | { ok: false; error: string }> {
  if (raw === null) return { ok: true, value: null };
  if (raw === "manual") return { ok: true, value: MANUAL_SOURCE };
  if (raw && typeof raw === "object") {
    const { type, id } = raw as { type?: unknown; id?: unknown };
    if (
      typeof type === "string" &&
      (SOURCE_REF_TYPES as readonly string[]).includes(type) &&
      Number.isInteger(id) &&
      (id as number) > 0
    ) {
      const external = await findExternalSource(db, type as SourceRefType, id as number);
      if (!external) return { ok: false, error: "来源指向的外部源不存在" };
      return { ok: true, value: importedSource(external) };
    }
  }
  return { ok: false, error: SOURCE_INPUT_ERROR };
}
