import type { Meta, StoryObj } from '@storybook/react';
import { PageHeader } from './PageHeader';
import { Button } from './Button';

const meta: Meta<typeof PageHeader> = {
  title: 'UI/PageHeader',
  component: PageHeader,
};

export default meta;
type Story = StoryObj<typeof PageHeader>;

export const Default: Story = {
  args: { title: 'Guidelines' },
};

export const WithActions: Story = {
  args: {
    title: 'Guidelines',
    actions: <Button>New guideline</Button>,
  },
};

export const WithDescription: Story = {
  args: {
    title: 'Guidelines',
    description: 'Policies and documents for everyone at Acme Inc.',
    actions: <Button>New guideline</Button>,
  },
};
