import type { ReactNode } from "react";
import { ExternalLink } from "@/components/external-link";
import { cn } from "@/lib/utils";

/**
 * 名称列的统一限长展示：超出以 `...` 省略、不换行撑高行高，悬停 tooltip 为完整名称。
 * 与列宽 token `columnWidth.name` 配套使用，避免长名称挤压其他列。
 */

/** 单行限长文本，供名称列与双行名称列复用 */
export function TruncatedText({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn("block min-w-0 truncate", className)} title={text}>
      {text}
    </span>
  );
}

/**
 * 列表名称单元格：可选站点图标，图标固定宽度不参与压缩，文字限长省略。
 * 若名称本身是链接（#199），地址由 `href` 承载，tooltip 仍显示完整名称。
 */
export function NameCell({
  name,
  icon,
  href,
  className,
}: {
  name: string;
  icon?: ReactNode;
  href?: string;
  className?: string;
}) {
  const shared = cn("flex min-w-0 items-center gap-1.5", className);
  const content = (
    <>
      {icon}
      <TruncatedText text={name} />
    </>
  );
  return href ? (
    <ExternalLink href={href} title={name} mono={false} className={shared}>
      {content}
    </ExternalLink>
  ) : (
    <div className={shared}>{content}</div>
  );
}
