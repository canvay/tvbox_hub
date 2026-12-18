import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  FieldSet,
  FieldLegend,
  FieldGroup,
  Field,
  FieldContent,
  FieldLabel,
  FieldTitle,
  FieldDescription,
  FieldError,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';

const meta = {
  title: 'UI/Field',
  component: Field,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  argTypes: {
    orientation: { control: 'select', options: ['vertical', 'horizontal', 'responsive'] },
  },
  render: (args) => (
    <FieldSet className="max-w-md">
      <FieldLegend>账户信息</FieldLegend>
      <FieldGroup>
        <Field {...args}>
          <FieldContent>
            <FieldLabel htmlFor="story-field-email">邮箱</FieldLabel>
            <FieldDescription>用于登录和接收通知。</FieldDescription>
          </FieldContent>
          <Input id="story-field-email" type="email" placeholder="name@example.com" />
        </Field>
      </FieldGroup>
    </FieldSet>
  ),
} satisfies Meta<typeof Field>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vertical: Story = { args: { orientation: 'vertical' } };
export const Horizontal: Story = { args: { orientation: 'horizontal' } };
