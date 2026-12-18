import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { ToastProvider } from '../src/toast/ToastContext';
import { AuthProvider } from '../src/auth/AuthContext';
import { getCurrentUser } from '../src/api/auth';
import { listShipments } from '../src/api/shipments';
import { ApiError, request } from '../src/api/client';
import { safeNext } from '../src/auth/safeNext';
import AppRoutes from '../src/routes';

vi.mock('../src/api/dashboard', () => ({ getDashboardSummary: vi.fn(() => new Promise(() => {})), getDashboardMap: vi.fn(() => new Promise(() => {})) }));
vi.mock('../src/api/auth', () => ({ login: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('../src/api/shipments', () => ({ listShipments: vi.fn(), getShipment: vi.fn() }));

const VIEWER = { id: 3, name: 'Vik Viewer', email: 'vik@shiptrack.in', role: 'viewer' };

function renderApp(path) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  getCurrentUser.mockReset();
  listShipments.mockReset();
  listShipments.mockReturnValue(new Promise(() => {}));
});

describe('session', () => {
  it('stays signed in after a page refresh when the stored token is still valid', async () => {
    localStorage.setItem('shiptrack.token', 'stored');
    getCurrentUser.mockResolvedValue({ data: VIEWER });

    renderApp('/dashboard');

    expect(await screen.findByRole('button', { name: 'Account: Vik Viewer' })).toBeInTheDocument();
  });

  it('forgets a stored token the server rejects and shows the sign-in page', async () => {
    localStorage.setItem('shiptrack.token', 'expired');
    getCurrentUser.mockRejectedValue(new ApiError({ status: 401, code: 'UNAUTHENTICATED', message: 'Please sign in to continue' }));

    renderApp('/dashboard');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(localStorage.getItem('shiptrack.token')).toBeNull();
  });

  it('signs out: clears the token and opens the sign-in page', async () => {
    localStorage.setItem('shiptrack.token', 'stored');
    getCurrentUser.mockResolvedValue({ data: VIEWER });
    renderApp('/dashboard');

    await userEvent.click(await screen.findByRole('button', { name: 'Account: Vik Viewer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(localStorage.getItem('shiptrack.token')).toBeNull();
  });
});

describe('session expiry (journey J-6)', () => {
  it('ends the session on a 401, shows a toast and asks the user to sign in again', async () => {
    localStorage.setItem('shiptrack.token', 'stored');
    getCurrentUser.mockResolvedValue({ data: VIEWER });
    renderApp('/shipments');
    await screen.findByRole('button', { name: 'Account: Vik Viewer' });

    // Any API call that comes back 401 (here: a fake fetch) triggers the handler.
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Please sign in to continue' } }), { status: 401 }),
    );
    await expect(request('GET', '/shipments')).rejects.toMatchObject({ status: 401 });

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Session expired, please sign in again');
    expect(localStorage.getItem('shiptrack.token')).toBeNull();
    vi.restoreAllMocks();
  });
});

describe('safeNext', () => {
  it('allows same-site paths and falls back to the dashboard for anything else', () => {
    expect(safeNext('/shipments/7?tab=details')).toBe('/shipments/7?tab=details');
    expect(safeNext(null)).toBe('/dashboard');
    expect(safeNext('https://evil.example')).toBe('/dashboard');
    expect(safeNext('//evil.example')).toBe('/dashboard');
    expect(safeNext('/\\evil.example')).toBe('/dashboard');
    expect(safeNext('/login?next=/x')).toBe('/dashboard');
  });
});
