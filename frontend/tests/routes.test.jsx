import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { ToastProvider } from '../src/toast/ToastContext';
import { AuthProvider } from '../src/auth/AuthContext';
import { getCurrentUser } from '../src/api/auth';
import AppRoutes from '../src/routes';

// Pages fetch data; these tests only check routing, so the shipments API never answers.
vi.mock('../src/api/shipments', () => ({ listShipments: vi.fn(() => new Promise(() => {})), getShipment: vi.fn() }));
vi.mock('../src/api/dashboard', () => ({ getDashboardSummary: vi.fn(() => new Promise(() => {})), getDashboardMap: vi.fn(() => new Promise(() => {})) }));
vi.mock('../src/api/auth', () => ({ login: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('../src/api/users', () => ({ listUsers: vi.fn(() => new Promise(() => {})), createUser: vi.fn(), updateUser: vi.fn() }));

const OPERATOR = { id: 2, name: 'Asha Rao', email: 'asha@shiptrack.in', role: 'operator' };

// Shows the current URL so tests can check redirects to /login.
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderAt(path, { signedIn = true, user = OPERATOR } = {}) {
  if (signedIn) {
    localStorage.setItem('shiptrack.token', 'stored-token');
    getCurrentUser.mockResolvedValue({ data: user });
  }
  return render(
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <AppRoutes />
            <Routes>
              <Route path="*" element={<LocationProbe />} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>,
  );
}

describe('routes', () => {
  it('shows a 403 page, not the users page, when an operator opens /users', async () => {
    renderAt('/users');

    expect(await screen.findByRole('heading', { name: 'You do not have access to this page' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
  });

  it('gives admins a Users link and the users page', async () => {
    renderAt('/users', { user: { ...OPERATOR, role: 'admin' } });

    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page');
  });

  it('redirects / to the dashboard and marks its nav link active', async () => {
    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Network overview' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
    expect(document.title).toBe('Dashboard · ShipTrack');
  });

  it('shows the signed-in user as initials that open a menu with role and Sign out', async () => {
    renderAt('/dashboard');

    const avatar = await screen.findByRole('button', { name: 'Account: Asha Rao' });
    expect(avatar).toHaveTextContent('AR');
    await userEvent.click(avatar);

    const menu = screen.getByRole('region', { name: 'Account' });
    expect(menu).toHaveTextContent('asha@shiptrack.in');
    expect(menu).toHaveTextContent('Operator');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('shows the not-found page for unknown paths', async () => {
    renderAt('/nowhere');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('sends a signed-out user to /login and remembers the page they wanted', async () => {
    renderAt('/shipments?status=delayed', { signedIn: false });

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/login?next=%2Fshipments%3Fstatus%3Ddelayed');
  });
});
