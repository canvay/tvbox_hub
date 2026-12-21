import { useState, type ReactNode } from "react";
import { GripVertical, Trash2 } from "lucide-react";
import { Button } from "./ui/button";
import { StateEmpty } from "./common/states";
import { cn } from "@/lib/utils";

/**
 * 可拖拽排序的列表：左侧手柄拖拽重排，右侧可选删除按钮。
 * 拖拽只从手柄发起，避免与行内输入框的文字选择冲突。
 */
export function SortableRows<T>({
  items,
  getKey,
  renderItem,
  onReorder,
  onRemove,
  emptyText,
}: {
  items: T[];
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  onReorder: (from: number, to: number) => void;
  onRemove?: (index: number) => void;
  emptyText?: string;
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  if (items.length === 0) {
    return <StateEmpty compact description={emptyText ?? "暂无条目"} />;
  }

  return (
    <ul className="divide-y divide-border rounded-base border border-border">
      {items.map((item, i) => (
        <li
          key={getKey(item, i)}
          onDragOver={(e) => {
            e.preventDefault();
            setOverIndex(i);
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (dragIndex !== null && dragIndex !== i) onReorder(dragIndex, i);
            setDragIndex(null);
            setOverIndex(null);
          }}
          className={cn(
            "flex items-center gap-2 px-2 py-1.5",
            overIndex === i && dragIndex !== null && dragIndex !== i && "bg-accent",
          )}
        >
          <span
            draggable
            aria-label="拖拽排序"
            title="拖拽排序"
            onDragStart={() => setDragIndex(i)}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
            className="cursor-grab text-subtle active:cursor-grabbing"
          >
            <GripVertical className="size-4" />
          </span>
          <div className="min-w-0 flex-1">{renderItem(item, i)}</div>
          {onRemove && (
            <Button variant="link-danger" size="icon" aria-label="删除" onClick={() => onRemove(i)}>
              <Trash2 />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 数组重排工具：把 from 位置的元素移到 to 位置 */
export function reorder<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}
