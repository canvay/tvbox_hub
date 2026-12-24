import "@tanstack/react-table";

declare module "@tanstack/react-table" {
  interface ColumnMeta<TData, TValue> {
    /** 视图选项中展示的中文列名 */
    label?: string;
    /** 同时作用于表头与单元格（如列宽类） */
    className?: string;
    thClassName?: string;
    tdClassName?: string;
    /** 自定义固定列定位（如勾选列宽度非默认 40px 时覆写名称列左偏移） */
    stickyClassName?: string;
  }
}
