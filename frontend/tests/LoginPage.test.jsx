import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LoginPage, { validateLogin } from '../src/pages/LoginPage';
import { login, refresh } from '../src/api/auth';
import { ApiError } from '../src/api/client';
import { AuthProvider } from '../src/auth/AuthContext';
import { ToastProvider } from '../src/toast/ToastContext';

vi.mock('../src/api/auth', () => ({
  login: vi.fn(),
  // No refresh cookie unless a test says otherwise (A-11).
  refresh: vi.fn(() => Promise.reject(new Error('no session'))),
  logout: vi.fn(() => Promise.resolve(null)),
  changePassword: vi.fn(),
}));

const ADMIN = { id: 1, name: 'A', email: 'ops@shiptrack.in', role: 'admin' };

function renderLogin(path = '/login') {
  return render(
    <ToastProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/dashboard" element={<h1>Dashboard</h1>} />
            <Route path="/shipments/:id" element={<h1>Shipment page</h1>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </ToastProvider>,
  );
}

const emailInput = () => screen.getByLabelText('Email');
const passwordInput = () => screen.getByLabelText('Password');

beforeEach(() => {
  login.mockReset();
  refresh.mockClear();
});

describe('LoginPage', () => {
  it('starts with empty fields and the right autocomplete attributes', () => {
    renderLogin();

    expect(emailInput()).toHaveValue('');
    expect(passwordInput()).toHaveValue('');
    expect(emailInput()).toHaveAttribute('autocomplete', 'username');
    expect(passwordInput()).toHaveAttribute('autocomplete', 'current-password');
  });

  it('rejects an empty form without calling the API and focuses the first invalid field', async () => {
    renderLogin();

    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(login).not.toHaveBeenCalled();
    expect(emailInput()).toHaveFocus();
    expect(emailInput()).toHaveAccessibleDescription('Enter your email.');
    expect(passwordInput()).toHaveAccessibleDescription('Enter your password.');
  });

  it('focuses the password when only the password is missing', async () => {
    renderLogin();

    await userEvent.type(emailInput(), 'ops@shiptrack.in{Enter}');

    expect(passwordInput()).toHaveFocus();
    expect(login).not.toHaveBeenCalled();
  });

  it('submits with Enter, sends a trimmed lowercase email and the password unchanged, then opens the dashboard', async () => {
    login.mockResolvedValue({ data: { token: 't', user: ADMIN } });
    renderLogin();

    await userEvent.type(emailInput(), '  Ops@ShipTrack.in ');
    await userEvent.type(passwordInput(), ' secret {Enter}');

    expect(login).toHaveBeenCalledWith({ email: 'ops@shiptrack.in', password: ' secret ' });
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(localStorage.getItem('shiptrack.token')).toBeNull(); // the token stays in memory (A-11)
  });

  it('goes back to the page in ?next= after signing in', async () => {
    login.mockResolvedValue({ data: { token: 't', user: ADMIN } });
    renderLogin('/login?next=%2Fshipments%2F42');

    await userEvent.type(emailInput(), 'ops@shiptrack.in');
    await userEvent.type(passwordInput(), 'secret{Enter}');

    expect(await screen.findByRole('heading', { name: 'Shipment page' })).toBeInTheDocument();
  });

  it('ignores a ?next= that points to another site', async () => {
    login.mockResolvedValue({ data: { token: 't', user: ADMIN } });
    renderLogin('/login?next=https%3A%2F%2Fevil.example');

    await userEvent.type(emailInput(), 'ops@shiptrack.in');
    await userEvent.type(passwordInput(), 'secret{Enter}');

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('sends a user who is already signed in to the dashboard', async () => {
    refresh.mockResolvedValueOnce({ data: { token: 't', user: ADMIN } });
    renderLogin();

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('disables the button and shows progress while signing in', async () => {
    login.mockReturnValue(new Promise(() => {}));
    renderLogin();

    await userEvent.type(emailInput(), 'ops@shiptrack.in');
    await userEvent.type(passwordInput(), 'secret{Enter}');

    expect(screen.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
  });

  it('shows the server message for wrong credentials and lets the user try again', async () => {
    login.mockRejectedValue(
      new ApiError({ status: 401, code: 'UNAUTHENTICATED', message: 'Invalid email or password' }),
    );
    renderLogin();

    await userEvent.type(emailInput(), 'ops@shiptrack.in');
    await userEvent.type(passwordInput(), 'wrong{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('shows the rate-limit message after too many attempts', async () => {
    login.mockRejectedValue(
      new ApiError({
        status: 429,
        code: 'RATE_LIMITED',
        message: 'Too many sign-in attempts. Try again in 15 minutes.',
      }),
    );
    renderLogin();

    await userEvent.type(emailInput(), 'ops@shiptrack.in');
    await userEvent.type(passwordInput(), 'guess1234{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many sign-in attempts. Try again in 15 minutes.');
  });

  it('shows the lockout message after five wrong passwords (A-11)', async () => {
    login.mockRejectedValue(
      new ApiError({
        status: 423,
        code: 'ACCOUNT_LOCKED',
        message: 'Too many failed sign-ins. Try again in 15 minutes.',
      }),
    );
    renderLogin();

    await userEvent.type(emailInput(), 'ops@shiptrack.in');
    await userEvent.type(passwordInput(), 'guess1234{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many failed sign-ins. Try again in 15 minutes.');
  });

  it('shows a generic message for unexpected server errors', async () => {
    login.mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Route not found' }));
    renderLogin();

    await userEvent.type(emailInput(), 'ops@shiptrack.in');
    await userEvent.type(passwordInput(), 'secret{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not sign in right now. Please try again.');
  });
});

describe('validateLogin', () => {
  it('checks email format and length, and never trims the password', () => {
    expect(validateLogin({ email: 'not-an-email', password: 'x' })).toEqual({ email: 'Enter a valid email address.' });
    expect(validateLogin({ email: `${'a'.repeat(250)}@b.in`, password: 'x' }).email).toBe(
      'Enter a valid email address.',
    );
    expect(validateLogin({ email: 'a@b.in', password: '   ' })).toEqual({});
    expect(validateLogin({ email: 'a@b.in', password: 'x'.repeat(129) }).password).toMatch(/at most 128/);
  });
});
