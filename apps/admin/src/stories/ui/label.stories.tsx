import type { Meta, StoryObj } from '@storybook/react-vite';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';

const meta = {
  title: 'UI/Label',
  component: Label,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  render: () => (
    <div className="grid w-full max-w-xs gap-2">
      <Label htmlFor="story-label-input">电子邮箱</Label>
      <Input id="story-label-input" type="email" placeholder="name@example.com" />
    </div>
  ),
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
