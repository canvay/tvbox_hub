import type { ComponentType } from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type RowAction = {
  label: string;
  onSelect: () => void;
  icon?: ComponentType<{ className?: string }>;
  destructive?: boolean;
  disabled?: boolean;
};

/** 行操作：shadcn-admin 风格的「...」下拉菜单，操作项收入菜单中 */
export function DataTableRowActions({
  actions,
  label = "更多操作",
}: {
  actions: RowAction[];
  label?: string;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={label}
          className="data-[state=open]:bg-accent"
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        {actions.map((action, index) => {
          const previous = actions[index - 1];
          const needsSeparator = index > 0 && (previous?.destructive || action.destructive);
          return (
            <div key={action.label}>
              {needsSeparator && <DropdownMenuSeparator />}
              <DropdownMenuItem
                onSelect={action.onSelect}
                disabled={action.disabled}
                className={cn(
                  action.destructive &&
                    "text-destructive focus:text-destructive [&_svg]:text-destructive",
                )}
              >
                {action.icon && <action.icon className="size-4" />}
                {action.label}
              </DropdownMenuItem>
            </div>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
