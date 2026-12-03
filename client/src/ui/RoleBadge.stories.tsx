import type { Meta, StoryObj } from '@storybook/react';
import { RoleBadge } from './RoleBadge';

const meta: Meta<typeof RoleBadge> = {
  title: 'UI/RoleBadge',
  component: RoleBadge,
};

export default meta;
type Story = StoryObj<typeof RoleBadge>;

export const Admin: Story = {
  args: { role: 'admin' },
};

export const Editor: Story = {
  args: { role: 'editor' },
};

export const Viewer: Story = {
  args: { role: 'viewer' },
};
