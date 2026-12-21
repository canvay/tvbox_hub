import { parseLiveLinesText } from "@/lib/live-lines";
import { Textarea } from "./ui/textarea";

/** 线路文本编辑器：每行一条线路，格式为「地址」或「地址$线路名」 */
export function LiveLineEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { lines, invalid } = parseLiveLinesText(value);

  return (
    <div className="flex flex-col gap-1.5">
      <Textarea
        aria-label="播放线路"
        placeholder={"http://example.com/live.m3u8$高清\nhttp://example.com/live2.m3u8$标清"}
        className="min-h-28 font-mono"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="text-xs text-muted-foreground">
        每行一条线路，格式为「地址」或「地址$线路名」，空行会被忽略。
      </p>
      {invalid.length > 0 && (
        <p className="text-xs text-danger">
          第 {invalid.map((item) => item.lineNumber).join("、")} 行格式无效，需以 http(s)://
          开头，线路名写在 $ 后
        </p>
      )}
      {lines.length === 0 && invalid.length === 0 && (
        <p className="text-xs text-subtle">至少填写一条线路</p>
      )}
    </div>
  );
}
