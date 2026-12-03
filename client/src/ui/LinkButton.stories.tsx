import type { Meta, StoryObj } from '@storybook/react';
import { MemoryRouter } from 'react-router-dom';
import { LinkButton } from './LinkButton';

const meta: Meta<typeof LinkButton> = {
  title: 'UI/LinkButton',
  component: LinkButton,
  decorators: [(Story) => <MemoryRouter>{Story()}</MemoryRouter>],
};
export default meta;
type Story = StoryObj<typeof LinkButton>;

export const Primary: Story = { args: { to: '/company/guidelines', children: 'All guidelines' } };
export const Secondary: Story = {
  args: { to: '/company/team', children: 'Add your team', type: 'default' },
};
