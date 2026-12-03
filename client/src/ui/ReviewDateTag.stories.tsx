import type { Meta, StoryObj } from '@storybook/react';
import { ReviewDateTag } from './ReviewDateTag';

const meta: Meta<typeof ReviewDateTag> = { title: 'UI/ReviewDateTag', component: ReviewDateTag };
export default meta;
type Story = StoryObj<typeof ReviewDateTag>;

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export const Overdue: Story = { args: { reviewDate: inDays(-10) } };
export const DueSoon: Story = { args: { reviewDate: inDays(12) } };
export const Later: Story = { args: { reviewDate: inDays(120) } };
export const None: Story = { args: { reviewDate: null } };
