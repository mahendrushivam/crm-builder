import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoleBadge } from '../RoleBadge';

describe('RoleBadge', () => {
  it.each([
    ['admin', 'Admin'],
    ['editor', 'Editor'],
    ['viewer', 'Viewer'],
  ] as const)('labels the %s role', (role, label) => {
    render(<RoleBadge role={role} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
