import type { Meta, StoryObj } from '@storybook/react';
import { UserAvatar } from './UserAvatar';

const meta: Meta<typeof UserAvatar> = { title: 'UI/UserAvatar', component: UserAvatar };
export default meta;
type Story = StoryObj<typeof UserAvatar>;

export const Small: Story = { args: { email: 'priya.shah@acme.com' } };
export const Default: Story = { args: { email: 'sam@acme.com', size: 'default' } };
export const WithName: Story = {
  args: { email: 'nina@acme.com', name: 'Nina Petrova', size: 'default' },
};
export const Muted: Story = {
  args: { email: 'riley@acme.com', name: 'Riley Brooks', size: 'default', muted: true },
};
