import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PasswordStrength } from '../PasswordStrength';

describe('PasswordStrength', () => {
  it('labels the strength for sighted and screen reader users', () => {
    const { rerender } = render(<PasswordStrength password="" />);
    expect(screen.queryByText(/Password strength/)).not.toBeInTheDocument();
    rerender(<PasswordStrength password="Longer-Passw0rd" />);
    expect(screen.getByText('Strong')).toBeInTheDocument();
    expect(screen.getByText(/Password strength/)).toBeInTheDocument();
  });
});
