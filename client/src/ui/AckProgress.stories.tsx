import type { Meta, StoryObj } from '@storybook/react';
import { AckProgress } from './AckProgress';

const meta: Meta<typeof AckProgress> = { title: 'UI/AckProgress', component: AckProgress };
export default meta;
type Story = StoryObj<typeof AckProgress>;

export const Healthy: Story = { args: { acknowledged: 21, total: 23 } };
export const Low: Story = { args: { acknowledged: 15, total: 23 } };
export const Empty: Story = { args: { acknowledged: 0, total: 0 } };
