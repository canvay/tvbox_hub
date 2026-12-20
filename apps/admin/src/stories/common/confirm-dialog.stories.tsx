import { useState, type ComponentProps } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";

function ConfirmDialogDemo(args: ComponentProps<typeof ConfirmDialog>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        删除站点
      </Button>
      <ConfirmDialog
        {...args}
        open={open}
        onOpenChange={setOpen}
        onConfirm={() => setOpen(false)}
      />
    </>
  );
}

const meta = {
  title: "Common/ConfirmDialog",
  component: ConfirmDialog,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  args: {
    open: false,
    onOpenChange: () => {},
    onConfirm: () => {},
    title: "确认操作？",
  },
  render: (args) => <ConfirmDialogDemo {...args} />,
} satisfies Meta<typeof ConfirmDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    title: "确认删除？",
    description: "删除后无法恢复，是否继续？",
    confirmLabel: "删除",
  },
};

export const NonDestructive: Story = {
  args: {
    title: "确认发布？",
    description: "发布后配置将立即生效。",
    confirmLabel: "发布",
    destructive: false,
  },
};

export const Busy: Story = {
  args: {
    title: "正在删除…",
    description: "请稍候，操作进行中。",
    confirmLabel: "删除中",
    busy: true,
  },
};
