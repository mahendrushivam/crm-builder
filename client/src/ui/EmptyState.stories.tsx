import type { Meta, StoryObj } from '@storybook/react';
import { EmptyState } from './EmptyState';

const meta: Meta<typeof EmptyState> = {
  title: 'UI/EmptyState',
  component: EmptyState,
};

export default meta;
type Story = StoryObj<typeof EmptyState>;

export const Default: Story = {
  args: { message: 'No guidelines uploaded yet' },
};

export const WithAction: Story = {
  args: {
    message: 'No guidelines yet',
    description: 'Upload your first policy so your team can read and acknowledge it.',
    action: <button type="button">New guideline</button>,
  },
};
