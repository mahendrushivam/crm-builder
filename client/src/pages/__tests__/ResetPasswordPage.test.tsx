import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ResetPasswordPage } from '../ResetPasswordPage';
import * as authApi from '../../api/auth';

vi.mock('../../api/auth');

const mockedAuthApi = vi.mocked(authApi);

function renderResetPasswordPage(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/login" element={<div>Login Page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ResetPasswordPage', () => {
  it('resets the password and navigates to login', async () => {
    mockedAuthApi.resetPassword.mockResolvedValue(undefined);

    renderResetPasswordPage('/reset-password?token=abc123');
    await userEvent.type(screen.getByLabelText('New password'), 'brand-new-password');
    await userEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    await waitFor(() => expect(screen.getByText('Login Page')).toBeInTheDocument());
    expect(mockedAuthApi.resetPassword).toHaveBeenCalledWith('abc123', 'brand-new-password');
  });

  it('shows an error when the token is invalid', async () => {
    mockedAuthApi.resetPassword.mockRejectedValue(new Error('400'));

    renderResetPasswordPage('/reset-password?token=bad-token');
    await userEvent.type(screen.getByLabelText('New password'), 'brand-new-password');
    await userEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(
      await screen.findByText('This reset link is invalid or has expired.'),
    ).toBeInTheDocument();
  });

  it('shows a missing-token warning without a token', () => {
    renderResetPasswordPage('/reset-password');

    expect(screen.getByText('Missing reset token.')).toBeInTheDocument();
  });
});
