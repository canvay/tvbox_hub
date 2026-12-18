import type { Meta, StoryObj } from '@storybook/react-vite';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { SidebarInset } from '@/components/ui/sidebar';
import { ShellProviders } from './providers';

const meta = {
  title: 'Layout/AppSidebar',
  component: AppSidebar,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <ShellProviders>
        <Story />
        <SidebarInset className="items-center justify-center text-sm text-muted-foreground">
          内容区
        </SidebarInset>
      </ShellProviders>
    ),
  ],
} satisfies Meta<typeof AppSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Light: Story = {};

export const Dark: Story = {
  parameters: { theme: 'dark' },
};
