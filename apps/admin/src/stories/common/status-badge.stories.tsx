import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  ConnectivityBadge,
  ConnectivitySummaryBadge,
  ExternalCheckBadge,
  HealthBadge,
  ServerStatusBadge,
  SiteCheckBadge,
  StatusBadge,
  type StatusTone,
} from "@/components/common/status-badge";

const meta = {
  title: "Common/StatusBadge",
  component: StatusBadge,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  args: { children: "状态" },
  argTypes: {
    tone: {
      control: "select",
      options: ["default", "ok", "danger", "warning", "primary", "outline"],
    },
  },
} satisfies Meta<typeof StatusBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "默认", tone: "default" } };
export const Ok: Story = { args: { children: "可用", tone: "ok" } };
export const Danger: Story = { args: { children: "失效", tone: "danger" } };
export const Warning: Story = { args: { children: "警告", tone: "warning" } };
export const Primary: Story = { args: { children: "主要", tone: "primary" } };
export const Outline: Story = { args: { children: "描边", tone: "outline" } };

export const AllTones: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      {(["default", "ok", "danger", "warning", "primary", "outline"] as StatusTone[]).map(
        (tone) => (
          <StatusBadge key={tone} tone={tone}>
            {tone}
          </StatusBadge>
        ),
      )}
    </div>
  ),
};

export const Health: Story = {
  name: "HealthBadge（健康状态）",
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <HealthBadge status="unknown" />
      <HealthBadge status="ok" />
      <HealthBadge status="failed" />
    </div>
  ),
};

export const ExternalCheck: Story = {
  name: "ExternalCheckBadge（外部配置源可达性）",
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <ExternalCheckBadge status="unknown" />
      <ExternalCheckBadge status="ok" />
      <ExternalCheckBadge status="fail" />
    </div>
  ),
};

export const Connectivity: Story = {
  name: "ConnectivityBadge（线路连通性）",
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <ConnectivityBadge ok />
      <ConnectivityBadge ok={false} />
      <ConnectivitySummaryBadge okCount={2} total={2} />
      <ConnectivitySummaryBadge okCount={1} total={2} />
    </div>
  ),
};

export const SiteCheck: Story = {
  name: "SiteCheckBadge（站点接口检测结果）",
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <SiteCheckBadge ok latencyMs={42} reason={null} />
      <SiteCheckBadge ok={false} latencyMs={0} reason="连接超时" />
    </div>
  ),
};

export const ServerStatus: Story = {
  name: "ServerStatusBadge（服务端状态）",
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <ServerStatusBadge ok />
      <ServerStatusBadge ok={false} />
    </div>
  ),
};
