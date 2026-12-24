import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { ToastProvider } from '../src/toast/ToastContext';
import { AuthProvider } from '../src/auth/AuthContext';
import { logout, refresh } from '../src/api/auth';
import { listShipments } from '../src/api/shipments';
import { ApiError, request } from '../src/api/client';
import { safeNext } from '../src/auth/safeNext';
import AppRoutes from '../src/routes';

vi.mock('../src/api/dashboard', () => ({
  getDashboardSummary: vi.fn(() => new Promise(() => {})),
  getDashboardMap: vi.fn(() => new Promise(() => {})),
  getHubActivity: vi.fn(() => new Promise(() => {})),
}));
vi.mock('../src/api/auth', () => ({
  login: vi.fn(),
  refresh: vi.fn(),
  logout: vi.fn(() => Promise.resolve(null)),
  changePassword: vi.fn(),
}));
vi.mock('../src/api/shipments', () => ({ listShipments: vi.fn(), getShipment: vi.fn() }));

const VIEWER = { id: 3, name: 'Vik Viewer', email: 'vik@shiptrack.in', role: 'viewer' };
const signedInAs = (user, token = 'access-1') => ({ data: { token, user, expiresAt: '2026-12-21T10:15:00.000Z' } });
const noSession = () => new ApiError({ status: 401, code: 'UNAUTHENTICATED', message: 'Please sign in to continue' });
const unauthorized = () =>
  new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Please sign in to continue' } }), {
    status: 401,
  });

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
  refresh.mockReset();
  logout.mockClear();
  listShipments.mockReset();
  listShipments.mockReturnValue(new Promise(() => {}));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('session (A-11: refresh cookie, token in memory)', () => {
  it('stays signed in after a page refresh while the refresh cookie is valid', async () => {
    refresh.mockResolvedValue(signedInAs(VIEWER));

    renderApp('/dashboard');

    expect(await screen.findByRole('button', { name: 'Account: Vik Viewer' })).toBeInTheDocument();
    expect(localStorage.getItem('shiptrack.token')).toBeNull();
  });

  it('shows the sign-in page without a valid cookie and removes a token left by an older version', async () => {
    localStorage.setItem('shiptrack.token', 'left-over');
    refresh.mockRejectedValue(noSession());

    renderApp('/dashboard');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(localStorage.getItem('shiptrack.token')).toBeNull();
    expect(screen.queryByText('Session expired, please sign in again')).not.toBeInTheDocument(); // plain visit
  });

  it('signs out on the server too and opens the sign-in page', async () => {
    refresh.mockResolvedValue(signedInAs(VIEWER));
    renderApp('/dashboard');

    await userEvent.click(await screen.findByRole('button', { name: 'Account: Vik Viewer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('links to the change password page from the account menu', async () => {
    refresh.mockResolvedValue(signedInAs(VIEWER));
    renderApp('/dashboard');

    await userEvent.click(await screen.findByRole('button', { name: 'Account: Vik Viewer' }));
    await userEvent.click(screen.getByRole('link', { name: 'Change password' }));

    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument();
  });
});

describe('session expiry (journey J-6)', () => {
  it('renews an expired access token once and repeats the request with the new token', async () => {
    refresh.mockResolvedValueOnce(signedInAs(VIEWER, 'access-1')).mockResolvedValueOnce(signedInAs(VIEWER, 'access-2'));
    renderApp('/shipments');
    await screen.findByRole('button', { name: 'Account: Vik Viewer' });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));

    await expect(request('GET', '/hubs')).resolves.toEqual({ data: [] });

    expect(refresh).toHaveBeenCalledTimes(2); // page load + this renewal
    expect(fetchSpy.mock.calls[0][1].headers.Authorization).toBe('Bearer access-1');
    expect(fetchSpy.mock.calls[1][1].headers.Authorization).toBe('Bearer access-2');
  });

  it('asks the server only once when several requests expire together', async () => {
    let finishRenewal;
    refresh
      .mockResolvedValueOnce(signedInAs(VIEWER, 'access-1'))
      .mockReturnValueOnce(new Promise((resolve) => (finishRenewal = () => resolve(signedInAs(VIEWER, 'access-2')))));
    renderApp('/shipments');
    await screen.findByRole('button', { name: 'Account: Vik Viewer' });
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, { headers }) =>
      Promise.resolve(
        headers.Authorization === 'Bearer access-2'
          ? new Response(JSON.stringify({ data: [] }), { status: 200 })
          : unauthorized(),
      ),
    );

    const both = Promise.all([request('GET', '/hubs'), request('GET', '/users')]);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    finishRenewal();

    await expect(both).resolves.toEqual([{ data: [] }, { data: [] }]);
    expect(refresh).toHaveBeenCalledTimes(2); // not 3: one renewal served both requests
  });

  it('ends the session when renewing fails, shows a toast and asks the user to sign in again', async () => {
    refresh.mockResolvedValueOnce(signedInAs(VIEWER)).mockRejectedValueOnce(noSession());
    renderApp('/shipments');
    await screen.findByRole('button', { name: 'Account: Vik Viewer' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(unauthorized());

    await expect(request('GET', '/shipments')).rejects.toMatchObject({ status: 401 });

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Session expired, please sign in again');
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
