import type { Meta, StoryObj } from "@storybook/react-vite";
import { PageShell } from "@/components/layout/page-shell";
import { SidebarInset } from "@/components/ui/sidebar";
import { PageHeader } from "@/components/common/page-header";
import { ShellProviders } from "./providers";

const meta = {
  title: "Layout/PageShell",
  component: PageShell,
  parameters: { layout: "fullscreen" },
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <ShellProviders>
        <SidebarInset>
          <Story />
        </SidebarInset>
      </ShellProviders>
    ),
  ],
  args: {
    children: (
      <div className="flex flex-col gap-4">
        <PageHeader title="示例页面" description="顶栏只含折叠按钮、搜索与主题切换。" />
        <p className="text-sm text-muted-foreground">
          页面标题由 PageHeader 承担，顶栏不再显示面包屑与 h1。
        </p>
      </div>
    ),
  },
} satisfies Meta<typeof PageShell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Light: Story = {};

export const Dark: Story = {
  parameters: { theme: "dark" },
};
