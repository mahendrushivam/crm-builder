import type { Meta, StoryObj } from '@storybook/react';
import { PasswordStrength } from './PasswordStrength';

const meta: Meta<typeof PasswordStrength> = {
  title: 'UI/PasswordStrength',
  component: PasswordStrength,
};
export default meta;
type Story = StoryObj<typeof PasswordStrength>;

export const Empty: Story = { args: { password: '' } };
export const Weak: Story = { args: { password: 'password' } };
export const Good: Story = { args: { password: 'LongerPassword' } };
export const Strong: Story = { args: { password: 'Longer-Passw0rd' } };
