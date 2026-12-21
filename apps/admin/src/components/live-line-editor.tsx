import { parseLiveLinesText } from "@/lib/live-lines";
import { FieldDescription, FieldError } from "./ui/field";
import { Textarea } from "./ui/textarea";

/** 线路文本编辑器：每行一条线路，格式为「地址」或「地址$线路名」 */
export function LiveLineEditor({
  id,
  value,
  onChange,
  error,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** 表单级线路校验错误（如提交时为空）；无效行错误由编辑器自身展示 */
  error?: string;
}) {
  const { lines, invalid } = parseLiveLinesText(value);
  const hasInvalid = invalid.length > 0;
  const hasError = hasInvalid || Boolean(error);
  const errorId = `${id}-error`;
  const descriptionId = `${id}-description`;
  const emptyHintId = `${id}-empty-hint`;
  const describedBy = [
    descriptionId,
    hasError ? errorId : undefined,
    !hasError && lines.length === 0 ? emptyHintId : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="flex flex-col gap-2">
      <Textarea
        id={id}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        placeholder={"http://example.com/live.m3u8$高清\nhttp://example.com/live2.m3u8$标清"}
        className="min-h-28 font-mono"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <FieldDescription id={descriptionId}>
        每行一条线路，格式为「地址」或「地址$线路名」，空行会被忽略。
      </FieldDescription>
      {hasError && (
        <FieldError id={errorId}>
          {hasInvalid
            ? `第 ${invalid.map((item) => item.lineNumber).join("、")} 行格式无效，需以 http(s):// 开头，线路名写在 $ 后`
            : error}
        </FieldError>
      )}
      {!hasError && lines.length === 0 && (
        <FieldDescription id={emptyHintId}>至少填写一条线路</FieldDescription>
      )}
    </div>
  );
}
