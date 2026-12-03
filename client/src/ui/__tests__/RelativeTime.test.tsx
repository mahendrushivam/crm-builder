import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RelativeTime } from '../RelativeTime';

describe('RelativeTime', () => {
  it('renders a machine-readable <time> with the exact date as its title', () => {
    const value = new Date(Date.now() - 2 * 86_400_000).toISOString();
    render(<RelativeTime value={value} />);
    const time = screen.getByText('2 days ago');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('datetime', value);
    expect(time.getAttribute('title')).toMatch(/\d{4}, \d{2}:\d{2}$/);
  });
});
