import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChangePasswordPage, { validatePasswordChange } from '../src/features/account/ChangePasswordPage';
import { changePassword } from '../src/api/auth';
import { ApiError } from '../src/api/client';
import { ToastProvider } from '../src/toast/ToastContext';

vi.mock('../src/api/auth', () => ({ changePassword: vi.fn() }));

function renderPage() {
  return render(
    <ToastProvider>
      <ChangePasswordPage />
    </ToastProvider>,
  );
}

async function fill({ current = 'Old-pass-1', next = 'New-pass-22', confirm = next } = {}) {
  if (current) await userEvent.type(screen.getByLabelText('Current password'), current);
  if (next) await userEvent.type(screen.getByLabelText('New password'), next);
  if (confirm) await userEvent.type(screen.getByLabelText('Repeat new password'), confirm);
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
}

beforeEach(() => {
  changePassword.mockReset();
});

describe('validatePasswordChange', () => {
  it('checks the same rules as the server, plus the repeat field', () => {
    expect(validatePasswordChange({ currentPassword: '', newPassword: 'short', confirmPassword: 'x' })).toEqual({
      currentPassword: 'Enter your current password',
      newPassword: 'Password must be 8–72 characters',
      confirmPassword: 'The two new passwords do not match',
    });
    expect(
      validatePasswordChange({
        currentPassword: 'Same-pass-1',
        newPassword: 'Same-pass-1',
        confirmPassword: 'Same-pass-1',
      }),
    ).toEqual({ newPassword: 'Choose a password different from the current one' });
    expect(
      validatePasswordChange({ currentPassword: 'a', newPassword: 'New-pass-22', confirmPassword: 'New-pass-22' }),
    ).toEqual({});
  });
});

describe('ChangePasswordPage (A-11)', () => {
  it('uses password-manager friendly fields', () => {
    renderPage();

    expect(screen.getByLabelText('Current password')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByLabelText('New password')).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'password');
  });

  it('does not call the server while the form has problems and focuses the first one', async () => {
    renderPage();

    await fill({ current: '', confirm: 'Different-1' });

    expect(changePassword).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Current password')).toHaveFocus();
    expect(screen.getByText('The two new passwords do not match')).toBeInTheDocument();
  });

  it('changes the password, clears the form and says other sessions were signed out', async () => {
    changePassword.mockResolvedValue(null);
    renderPage();

    await fill();

    expect(changePassword).toHaveBeenCalledWith({
      currentPassword: 'Old-pass-1',
      newPassword: 'New-pass-22',
      confirmPassword: 'New-pass-22',
    });
    expect(await screen.findByText('Password changed. Your other sessions were signed out.')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });

  it('shows the server message next to the current password when it is wrong', async () => {
    changePassword.mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Current password is incorrect',
        details: [{ field: 'currentPassword', message: 'Current password is incorrect' }],
      }),
    );
    renderPage();

    await fill();

    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveFocus();
  });

  it('shows other errors above the button', async () => {
    changePassword.mockRejectedValue(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }),
    );
    renderPage();

    await fill();

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
  });
});
