import type { ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTableToolbar, DataTableView, useDataTable } from "@/components/data-table";
import { StateEmpty } from "@/components/common/states";
import { HealthBadge } from "@/components/common/status-badge";

interface Row {
  id: number;
  name: string;
  status: "unknown" | "ok" | "failed";
  delay: number;
}

const rows: Row[] = [
  { id: 1, name: "线路 A", status: "ok", delay: 120 },
  { id: 2, name: "线路 B", status: "failed", delay: 0 },
  { id: 3, name: "线路 C", status: "unknown", delay: 0 },
  { id: 4, name: "线路 D", status: "ok", delay: 85 },
];

const columns: ColumnDef<Row>[] = [
  { accessorKey: "name", header: "名称", cell: ({ row }) => row.original.name },
  {
    accessorKey: "status",
    header: "状态",
    cell: ({ row }) => <HealthBadge status={row.original.status} />,
  },
  {
    accessorKey: "delay",
    header: "延迟(ms)",
    cell: ({ row }) => <span className="tabular-nums">{row.original.delay}</span>,
  },
];

function DemoTable({
  data,
  loading,
  empty,
}: {
  data: Row[];
  loading?: boolean;
  empty?: ReactNode;
}) {
  const { table } = useDataTable({
    data,
    columns,
    getRowId: (row) => String(row.id),
  });
  return (
    <DataTableView
      table={table}
      loading={loading}
      empty={empty}
      toolbar={<DataTableToolbar table={table} searchKey="name" searchPlaceholder="按名称搜索" />}
    />
  );
}

const meta = {
  title: "Common/DataTable",
  component: DemoTable,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  args: { data: rows },
} satisfies Meta<typeof DemoTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: { data: [], empty: <StateEmpty description="还没有任何线路" /> },
};

export const Loading: Story = {
  args: { loading: true },
};

export const WithSelection: Story = {
  args: { data: rows.slice(0, 2) },
};
