import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageHeader } from '../PageHeader';

describe('PageHeader', () => {
  it('renders the title as the page heading', () => {
    render(<PageHeader title="Guidelines" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Guidelines' })).toBeInTheDocument();
  });

  it('renders a description when provided', () => {
    render(<PageHeader title="Guidelines" description="Policies for everyone" />);
    expect(screen.getByText('Policies for everyone')).toBeInTheDocument();
  });

  it('renders actions when provided', () => {
    render(<PageHeader title="Guidelines" actions={<button>New</button>} />);
    expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument();
  });

  it('omits the actions container when none are provided', () => {
    render(<PageHeader title="Guidelines" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
