import type { Meta, StoryObj } from "@storybook/react-vite";
import { SourceCell, TimestampsCell } from "@/components/common/data-identity";

const meta = {
  title: "Common/DataIdentity",
  parameters: { layout: "centered" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** 来源的三种形态：手动添加、导入 · 外部源名、存量留空（「—」，无悬停提示） */
export const Sources: Story = {
  render: () => (
    <table className="w-96 text-sm">
      <thead>
        <tr>
          <th className="py-1 text-left font-medium">来源</th>
          <th className="py-1 text-left font-medium">说明</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="py-1">
            <SourceCell source={{ kind: "manual", ref: null, name: null }} />
          </td>
          <td className="text-muted-foreground py-1">手动添加</td>
        </tr>
        <tr>
          <td className="py-1">
            <SourceCell source={{ kind: "import", ref: "external-config:3", name: "聚合配置" }} />
          </td>
          <td className="text-muted-foreground py-1">从外部数据源导入</td>
        </tr>
        <tr>
          <td className="py-1">
            <SourceCell source={null} />
          </td>
          <td className="text-muted-foreground py-1">存量数据，来源留空</td>
        </tr>
      </tbody>
    </table>
  ),
};

/** 「时间」双行：上添加、下更新，完整时间在悬停提示里 */
export const Timestamps: Story = {
  render: () => (
    <TimestampsCell createdAt="2026-12-01T08:30:00.000Z" updatedAt="2026-12-23T14:05:00.000Z" />
  ),
};
