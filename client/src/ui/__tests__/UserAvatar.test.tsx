import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { UserAvatar } from '../UserAvatar';

describe('UserAvatar', () => {
  it('shows initials and uses a stable colour per email', () => {
    const { container, rerender } = render(<UserAvatar email="priya.shah@acme.com" />);
    expect(screen.getByText('PS')).toBeInTheDocument();
    const color = (container.firstElementChild as HTMLElement).style.backgroundColor;
    rerender(<UserAvatar email="priya.shah@acme.com" />);
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(color);
  });

  it('prefers initials from the name, and greys out when muted', () => {
    const { container } = render(<UserAvatar email="x@acme.com" name="Nina van Petrova" muted />);
    expect(screen.getByText('NP')).toBeInTheDocument();
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'rgb(107, 114, 128)',
    );
  });
});
