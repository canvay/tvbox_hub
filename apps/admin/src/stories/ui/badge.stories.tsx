import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "@/components/ui/badge";

const meta = {
  title: "UI/Badge",
  component: Badge,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "outline", "ok", "danger", "warning", "primary"],
    },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "默认" } };
export const Outline: Story = { args: { children: "描边", variant: "outline" } };
export const Ok: Story = { args: { children: "成功", variant: "ok" } };
export const Danger: Story = { args: { children: "危险", variant: "danger" } };
export const Warning: Story = { args: { children: "警告", variant: "warning" } };
export const Primary: Story = { args: { children: "主要", variant: "primary" } };
