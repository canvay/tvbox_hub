import type { Meta, StoryObj } from "@storybook/react-vite";
import { RefreshCwIcon } from "lucide-react";
import { FilterBar, filterSearchClass, filterSelectClass } from "@/components/common/filter-bar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";

const meta = {
  title: "Common/FilterBar",
  component: FilterBar,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  args: { children: null },
  render: () => (
    <FilterBar>
      <Input className={filterSearchClass} placeholder="搜索名称或地址…" />
      <Select>
        <SelectTrigger className={filterSelectClass}>
          <SelectValue placeholder="全部状态" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部状态</SelectItem>
          <SelectItem value="enabled">启用</SelectItem>
          <SelectItem value="disabled">停用</SelectItem>
        </SelectContent>
      </Select>
      <Button variant="secondary" size="sm">
        <RefreshCwIcon /> 刷新
      </Button>
    </FilterBar>
  ),
} satisfies Meta<typeof FilterBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
