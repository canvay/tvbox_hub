import type { Meta, StoryObj } from "@storybook/react-vite";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

const meta = {
  title: "UI/Tabs",
  component: Tabs,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  render: (args) => (
    <Tabs {...args} defaultValue="overview" className="max-w-md">
      <TabsList>
        <TabsTrigger value="overview">概览</TabsTrigger>
        <TabsTrigger value="settings">设置</TabsTrigger>
      </TabsList>
      <TabsContent value="overview">这里是概览内容。</TabsContent>
      <TabsContent value="settings">这里是设置内容。</TabsContent>
    </Tabs>
  ),
} satisfies Meta<typeof Tabs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Line: Story = {
  render: (args) => (
    <Tabs {...args} defaultValue="overview" className="max-w-md">
      <TabsList variant="line">
        <TabsTrigger value="overview">概览</TabsTrigger>
        <TabsTrigger value="settings">设置</TabsTrigger>
      </TabsList>
      <TabsContent value="overview">这里是概览内容。</TabsContent>
      <TabsContent value="settings">这里是设置内容。</TabsContent>
    </Tabs>
  ),
};
