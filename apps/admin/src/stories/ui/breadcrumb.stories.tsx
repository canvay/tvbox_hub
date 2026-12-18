import type { Meta, StoryObj } from '@storybook/react-vite';
import { Breadcrumb } from '@/components/ui/breadcrumb';

const meta = {
  title: 'UI/Breadcrumb',
  component: Breadcrumb,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta<typeof Breadcrumb>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    items: [
      { label: '首页', href: '#' },
      { label: '频道库', href: '#' },
      { label: '频道详情' },
    ],
  },
};

export const Single: Story = {
  args: { items: [{ label: '当前页面' }] },
};
