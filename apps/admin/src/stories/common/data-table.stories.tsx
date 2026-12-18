import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DataTable, type DataTableColumn } from '@/components/common/data-table';
import { StateEmpty } from '@/components/common/states';
import { HealthBadge } from '@/components/common/status-badge';

interface Row {
  id: number;
  name: string;
  status: 'unknown' | 'ok' | 'failed';
  delay: number;
}

const rows: Row[] = [
  { id: 1, name: '线路 A', status: 'ok', delay: 120 },
  { id: 2, name: '线路 B', status: 'failed', delay: 0 },
  { id: 3, name: '线路 C', status: 'unknown', delay: 0 },
  { id: 4, name: '线路 D', status: 'ok', delay: 85 },
];

const columns: DataTableColumn<Row>[] = [
  { key: 'name', header: '名称', cell: (row) => row.name },
  { key: 'status', header: '状态', cell: (row) => <HealthBadge status={row.status} /> },
  { key: 'delay', header: '延迟(ms)', cell: (row) => <span className="tabular-nums">{row.delay}</span> },
];

const TypedDataTable = DataTable<Row>;

const meta = {
  title: 'Common/DataTable',
  component: TypedDataTable,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: {
    columns,
    rows,
    rowKey: (row: Row) => row.id,
  },
} satisfies Meta<typeof TypedDataTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: { rows: [], empty: <StateEmpty description="还没有任何线路" /> },
};

export const Loading: Story = {
  args: { loading: true },
};

export const WithPagination: Story = {
  render: (args) => {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(2);
    return (
      <DataTable
        {...args}
        pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
      />
    );
  },
};
