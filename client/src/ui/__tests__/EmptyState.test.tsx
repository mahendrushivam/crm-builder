import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EmptyState } from '../EmptyState';

describe('EmptyState', () => {
  it('renders the provided message', () => {
    render(<EmptyState message="No guidelines uploaded yet" />);
    expect(screen.getByText('No guidelines uploaded yet')).toBeInTheDocument();
  });

  it('renders a description and call to action', () => {
    render(
      <EmptyState
        message="No guidelines yet"
        description="Upload one"
        action={<button>New</button>}
      />,
    );
    expect(screen.getByText('Upload one')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument();
  });
});
