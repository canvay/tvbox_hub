import type { Meta, StoryObj } from "@storybook/react-vite";
import { Search } from "@/components/search";
import { ThemeSwitch } from "@/components/theme-switch";
import { ShellProviders } from "./providers";

const meta = {
  title: "Layout/Toolbar",
  component: Search,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <ShellProviders>
        <div className="flex items-center gap-2 p-4">
          <Story />
          <ThemeSwitch />
        </div>
      </ShellProviders>
    ),
  ],
} satisfies Meta<typeof Search>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 点击搜索按钮（或 Cmd+K）打开命令面板，可搜索页面并切换主题。 */
export const Light: Story = {};

export const Dark: Story = {
  parameters: { theme: "dark" },
};
