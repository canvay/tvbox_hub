import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@/components/ui/button";

const meta = {
  title: "UI/Button",
  component: Button,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "secondary", "ghost", "destructive", "link", "link-danger"],
    },
    size: { control: "select", options: ["default", "sm", "lg", "icon"] },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "按钮" } };
export const Secondary: Story = { args: { children: "次要按钮", variant: "secondary" } };
export const Ghost: Story = { args: { children: "幽灵按钮", variant: "ghost" } };
export const Destructive: Story = { args: { children: "危险按钮", variant: "destructive" } };
export const Link: Story = { args: { children: "链接按钮", variant: "link" } };
export const LinkDanger: Story = { args: { children: "危险链接", variant: "link-danger" } };
export const Small: Story = { args: { children: "小按钮", size: "sm" } };
export const Large: Story = { args: { children: "大按钮", size: "lg" } };
export const Icon: Story = { args: { children: "★", size: "icon" } };
export const Disabled: Story = { args: { children: "禁用", disabled: true } };
