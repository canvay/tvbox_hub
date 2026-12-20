import type { Meta, StoryObj } from "@storybook/react-vite";
import { Input } from "@/components/ui/input";

const meta = {
  title: "UI/Input",
  component: Input,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  argTypes: {
    type: { control: "select", options: ["text", "email", "password", "number"] },
  },
  render: (args) => <Input {...args} className="max-w-xs" />,
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { placeholder: "请输入内容" } };
export const Email: Story = { args: { type: "email", placeholder: "name@example.com" } };
export const Password: Story = { args: { type: "password", placeholder: "密码" } };
export const Disabled: Story = { args: { placeholder: "禁用", disabled: true } };
