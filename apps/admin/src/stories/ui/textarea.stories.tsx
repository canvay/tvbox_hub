import type { Meta, StoryObj } from "@storybook/react-vite";
import { Textarea } from "@/components/ui/textarea";

const meta = {
  title: "UI/Textarea",
  component: Textarea,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  render: (args) => <Textarea {...args} className="max-w-sm" />,
} satisfies Meta<typeof Textarea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { placeholder: "请输入描述…" } };
export const Disabled: Story = { args: { placeholder: "禁用", disabled: true } };
