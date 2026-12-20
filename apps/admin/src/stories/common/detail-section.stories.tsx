import type { Meta, StoryObj } from "@storybook/react-vite";
import { DetailSection, DetailField } from "@/components/common/detail-section";
import { Button } from "@/components/ui/button";

const meta = {
  title: "Common/DetailSection",
  component: DetailSection,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  args: { children: null },
  render: (args) => (
    <DetailSection {...args}>
      <dl className="grid grid-cols-2 gap-4">
        <DetailField label="名称">示例频道</DetailField>
        <DetailField label="状态">启用</DetailField>
        <DetailField label="地址">https://example.com/playlist.m3u8</DetailField>
        <DetailField label="最后检测">2026-12-18 10:30</DetailField>
      </dl>
    </DetailSection>
  ),
} satisfies Meta<typeof DetailSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { title: "基本信息" },
};

export const WithDescription: Story = {
  args: {
    title: "基本信息",
    description: "频道的静态属性与来源信息。",
  },
};

export const WithActions: Story = {
  args: {
    title: "基本信息",
    description: "频道的静态属性与来源信息。",
    actions: (
      <Button size="sm" variant="secondary">
        编辑
      </Button>
    ),
  },
};
