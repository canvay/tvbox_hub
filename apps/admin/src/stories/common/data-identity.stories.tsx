import type { Meta, StoryObj } from "@storybook/react-vite";
import { SourceCell, TimestampsCell } from "@/components/common/data-identity";

const meta = {
  title: "Common/DataIdentity",
  parameters: { layout: "centered" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** 来源的三种形态：手动添加、导入 · 外部源名、存量留空（`-`，text-muted-foreground，无悬停提示） */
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

/** 「时间」列表：只显示更新时间短时间，完整时间在悬停提示里 */
export const Timestamps: Story = {
  render: () => <TimestampsCell updatedAt="2026-12-23T14:05:00.000Z" />,
};

/** 「时间」详情：添加时间与更新时间同时可见 */
export const TimestampsDetail: Story = {
  render: () => (
    <TimestampsCell
      createdAt="2026-12-01T08:30:00.000Z"
      updatedAt="2026-12-23T14:05:00.000Z"
      showCreated
    />
  ),
};
