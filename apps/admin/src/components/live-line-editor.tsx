import type { LiveLine } from "@tvbox-hub/shared";
import { Plus } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { SortableRows, reorder } from "./sortable-list";

/** 结构化线路编辑器：每行 = 地址 + 可选线路名，支持拖拽排序、增删 */
export function LiveLineEditor({
  lines,
  onChange,
}: {
  lines: LiveLine[];
  onChange: (lines: LiveLine[]) => void;
}) {
  function update(index: number, patch: Partial<LiveLine>) {
    onChange(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  const hasInvalidUrl = lines.some((line) => !/^https?:\/\//i.test(line.url.trim()));

  return (
    <div className="flex flex-col gap-2">
      <SortableRows
        items={lines}
        getKey={(_, i) => String(i)}
        onReorder={(from, to) => onChange(reorder(lines, from, to))}
        onRemove={
          lines.length > 1
            ? (i) => onChange(lines.filter((_, idx) => idx !== i))
            : undefined
        }
        renderItem={(line, i) => (
          <div className="flex flex-col gap-1.5 sm:flex-row">
            <Input
              aria-label={`线路 ${i + 1} 地址`}
              placeholder="http(s)://..."
              value={line.url}
              onChange={(e) => update(i, { url: e.target.value })}
            />
            <Input
              aria-label={`线路 ${i + 1} 名称`}
              placeholder="线路名（可选，如高清）"
              className="sm:w-40"
              value={line.name ?? ""}
              onChange={(e) => update(i, { name: e.target.value.trim() || undefined })}
            />
          </div>
        )}
      />
      {hasInvalidUrl && (
        <p className="text-xs text-danger">每条线路都需填写以 http(s):// 开头的地址</p>
      )}
      {lines.length <= 1 && <p className="text-xs text-subtle">至少保留一条线路</p>}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => onChange([...lines, { url: "" }])}
      >
        <Plus />
        添加线路
      </Button>
    </div>
  );
}

/** 校验线路列表是否可保存：至少一条且每条 URL 合法 */
export function isLinesValid(lines: LiveLine[]): boolean {
  return lines.length > 0 && lines.every((l) => /^https?:\/\//i.test(l.url.trim()));
}
