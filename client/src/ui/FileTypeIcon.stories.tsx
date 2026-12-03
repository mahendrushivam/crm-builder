import type { Meta, StoryObj } from '@storybook/react';
import { FileTypeIcon } from './FileTypeIcon';

const meta: Meta<typeof FileTypeIcon> = { title: 'UI/FileTypeIcon', component: FileTypeIcon };
export default meta;
type Story = StoryObj<typeof FileTypeIcon>;

export const Pdf: Story = { args: { mimeType: 'application/pdf' } };
export const Word: Story = {
  args: { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
};
export const Spreadsheet: Story = {
  args: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
};
export const Text: Story = { args: { mimeType: 'text/plain' } };
export const Small: Story = { args: { mimeType: 'application/pdf', size: 'small' } };
