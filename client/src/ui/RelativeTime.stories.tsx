import type { Meta, StoryObj } from '@storybook/react';
import { RelativeTime } from './RelativeTime';

const meta: Meta<typeof RelativeTime> = { title: 'UI/RelativeTime', component: RelativeTime };
export default meta;
type Story = StoryObj<typeof RelativeTime>;

export const TwoDaysAgo: Story = {
  args: { value: new Date(Date.now() - 2 * 86_400_000).toISOString() },
};
export const LastYear: Story = { args: { value: '2025-03-04T10:00:00.000Z' } };
