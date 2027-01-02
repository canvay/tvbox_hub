/**
 * 统一的列宽约定（table-auto 自动布局）：
 * - 勾选列、名称列、操作列固定宽并左/右 sticky，表格超宽时保持可见；
 * - 地址等长文本列用 min-w-64 max-w-0 吸收剩余空间并配合 truncate 截断，
 *   超宽时也不会被挤到不可读；
 * - 其余列按内容自适应，随容器横向滚动查看。
 */
export const columnWidth = {
  /** 勾选列：固定 40px（复选框 16px + 左内边距 8px + 右内边距 16px），与名称列的 sticky 左偏移一致 */
  select: "w-10 min-w-10 max-w-10 pr-4",
  /** 操作列（表头留空，宽度贴合单个图标按钮） */
  actions: "w-11 min-w-11",
  /** 数值/计数等极短列 */
  count: "w-20",
  /** 频道数 / 线路数等计数文本列：最小 256px 并吸收剩余宽度，保证数值完整可见（#225） */
  countText: "min-w-64 max-w-0",
  /** 类型/格式/状态等短字段列 */
  short: "w-28",
  /** 徽标组合、状态+延迟等紧凑列 */
  compact: "w-36",
  /** 名称、所属对象等中等列 */
  medium: "w-44",
  /** 所属对象列（默认隐藏时释放宽度给地址列，开启后不超过 180px） */
  owner: "w-44 max-w-45",
  /** 名称列：统一 180px 固定宽并配合 truncate，避免长名称挤压其他列（#212 / #194 事项 49） */
  name: "w-45 min-w-45 max-w-45",
  /** 频道列表等次级长文本列：最大 256px 并配合 truncate，避免长频道名挤压其他列（#224） */
  channels: "w-64 min-w-0 max-w-64",
  /** 固定长度的长字段列（如 md5） */
  wide: "w-64",
  /** 地址等长文本列：最小 256px 并吸收剩余宽度，不撑破表格 */
  address: "min-w-64 max-w-0",
} as const;

/** 固定列定位 token：勾选列/名称列左固定、操作列右固定，层级高于普通滚动列 */
export const stickyPosition = {
  left: "sticky left-0 z-20",
  right: "sticky right-0 z-20",
  nameAfterSelect: "sticky left-10 z-10",
  nameAfterWideSelect: "sticky left-14 z-10",
  nameOnly: "sticky left-0 z-10",
} as const;

/**
 * 固定列定位：勾选列与名称列左固定、操作列右固定，其余列可横向滚动。
 * 名称列左偏移等于勾选列宽度 40px（无勾选列时贴左）；页面可用 stickyClassName 覆盖特殊宽度。
 */
export function stickyColumnClass(
  className: string | undefined,
  stickyClassName: string | undefined,
  hasSelect: boolean,
): string {
  if (stickyClassName) return stickyClassName;
  if (!className) return "";
  if (className.includes(columnWidth.select)) return stickyPosition.left;
  if (className.includes(columnWidth.name)) {
    return hasSelect ? stickyPosition.nameAfterSelect : stickyPosition.nameOnly;
  }
  if (className.includes(columnWidth.actions)) return stickyPosition.right;
  return "";
}

/** 是否存在左固定的勾选列（决定名称列的 sticky 左偏移） */
export function isStickySelectColumn(
  className: string | undefined,
  stickyClassName: string | undefined,
): boolean {
  return Boolean(
    stickyClassName === stickyPosition.left || className?.includes(columnWidth.select),
  );
}
