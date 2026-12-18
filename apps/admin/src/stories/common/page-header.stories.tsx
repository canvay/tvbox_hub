import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlusIcon } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';

const meta = {
  title: 'Common/PageHeader',
  component: PageHeader,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta<typeof PageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { title: '频道库' },
};

export const WithDescription: Story = {
  args: {
    title: '频道库',
    description: '管理所有直播频道与分组归属。',
  },
};

export const WithActions: Story = {
  args: {
    title: '频道库',
    description: '管理所有直播频道与分组归属。',
    actions: (
      <Button size="sm">
        <PlusIcon /> 新建频道
      </Button>
    ),
  },
};
