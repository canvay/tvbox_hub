import type { LiveLine } from "@tvbox-hub/shared";
import { parseLiveLine, serializeLiveLine } from "@tvbox-hub/shared";

/** 把线路列表序列化为编辑框文本：每行一条，`地址$线路名` */
export function serializeLiveLinesText(lines: LiveLine[]): string {
  return lines.map(serializeLiveLine).join("\n");
}

export interface ParsedLiveLinesText {
  lines: LiveLine[];
  /** 无法识别的行及其从 1 开始的行号 */
  invalid: Array<{ lineNumber: number; text: string }>;
}

/** 解析编辑框文本中的线路：每个非空行一条，格式 `地址` 或 `地址$线路名` */
export function parseLiveLinesText(text: string): ParsedLiveLinesText {
  const lines: LiveLine[] = [];
  const invalid: ParsedLiveLinesText["invalid"] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const line = parseLiveLine(trimmed);
    if (line) lines.push(line);
    else invalid.push({ lineNumber: index + 1, text: trimmed });
  });
  return { lines, invalid };
}

/** 编辑框文本是否可保存：至少一条线路且没有无法识别的行 */
export function isLinesTextValid(text: string): boolean {
  const { lines, invalid } = parseLiveLinesText(text);
  return lines.length > 0 && invalid.length === 0;
}
