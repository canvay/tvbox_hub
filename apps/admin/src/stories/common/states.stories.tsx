import type { Meta, StoryObj } from "@storybook/react-vite";
import { StateEmpty, StateLoading, StateSpinner, StateError } from "@/components/common/states";
import { Button } from "@/components/ui/button";

const meta = {
  title: "Common/States",
  component: StateEmpty,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
} satisfies Meta<typeof StateEmpty>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: { title: "暂无数据", description: "还没有任何频道，先创建一条吧。" },
};

export const EmptyWithAction: Story = {
  args: {
    title: "暂无频道",
    description: "创建频道后即可在此管理。",
    action: <Button size="sm">新建频道</Button>,
  },
};

export const EmptyCompact: Story = {
  name: "StateEmpty（compact）",
  args: {
    compact: true,
    description: "没有匹配的接口",
  },
};

export const Loading: Story = {
  render: () => <StateLoading rows={3} />,
};

export const Spinner: Story = {
  render: () => <StateSpinner text="加载中，请稍候…" />,
};

export const Error: Story = {
  render: () => <StateError message="无法连接到服务端，请稍后重试。" onRetry={() => {}} />,
};
