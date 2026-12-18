import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';

const meta = {
  title: 'UI/Card',
  component: Card,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  render: () => (
    <Card className="max-w-sm">
      <CardHeader>
        <CardTitle>卡片标题</CardTitle>
        <CardDescription>对卡片内容的简要描述。</CardDescription>
      </CardHeader>
      <CardContent>这里是卡片的主要内容区域，可以放任意节点。</CardContent>
    </Card>
  ),
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
