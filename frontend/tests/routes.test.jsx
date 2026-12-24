import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { ToastProvider } from '../src/toast/ToastContext';
import { AuthProvider } from '../src/auth/AuthContext';
import { refresh } from '../src/api/auth';
import AppRoutes from '../src/routes';

// Pages fetch data; these tests only check routing, so the shipments API never answers.
vi.mock('../src/api/shipments', () => ({ listShipments: vi.fn(() => new Promise(() => {})), getShipment: vi.fn() }));
vi.mock('../src/api/dashboard', () => ({
  getDashboardSummary: vi.fn(() => new Promise(() => {})),
  getDashboardMap: vi.fn(() => new Promise(() => {})),
  getHubActivity: vi.fn(() => new Promise(() => {})),
}));
vi.mock('../src/api/auth', () => ({
  login: vi.fn(),
  // No refresh cookie unless a test says otherwise (A-11).
  refresh: vi.fn(() => Promise.reject(new Error('no session'))),
  logout: vi.fn(() => Promise.resolve(null)),
  changePassword: vi.fn(),
}));
vi.mock('../src/api/users', () => ({
  listUsers: vi.fn(() => new Promise(() => {})),
  createUser: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock('../src/api/tracking', () => ({ getPublicTracking: vi.fn(() => new Promise(() => {})) }));
vi.mock('../src/api/insights', () => ({ getInsights: vi.fn(() => new Promise(() => {})) }));
vi.mock('../src/api/audit', () => ({ listAuditLogs: vi.fn(() => new Promise(() => {})) }));

const OPERATOR = { id: 2, name: 'Asha Rao', email: 'asha@shiptrack.in', role: 'operator' };

// Shows the current URL so tests can check redirects to /login.
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderAt(path, { signedIn = true, user = OPERATOR } = {}) {
  if (signedIn) {
    refresh.mockResolvedValueOnce({ data: { token: 'access-token', user } });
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
  it('offers a skip link as the first Tab stop that points at the main region', async () => {
    renderAt('/shipments');
    await screen.findByRole('link', { name: 'Shipments' });

    await userEvent.tab();

    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
  });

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

  it('shows a 403 page and no Activity link when an operator opens /activity (A-02)', async () => {
    renderAt('/activity');

    expect(await screen.findByRole('heading', { name: 'You do not have access to this page' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Activity' })).not.toBeInTheDocument();
  });

  it('gives admins an Activity link and the activity page', async () => {
    renderAt('/activity', { user: { ...OPERATOR, role: 'admin' } });

    expect(await screen.findByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Activity' })).toHaveAttribute('aria-current', 'page');
  });

  it('redirects / to the dashboard and marks its nav link active', async () => {
    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Network overview' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
    // The title is set in an effect that may run just after the heading appears (flaky when checked once).
    await waitFor(() => expect(document.title).toBe('Dashboard · ShipTrack'));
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

  it('opens the CSV import page for operators, not as a shipment id (A-06)', async () => {
    renderAt('/shipments/import');

    expect(await screen.findByRole('heading', { name: 'Import shipments' })).toBeInTheDocument();
  });

  it('shows a 403 page when a viewer opens /shipments/import', async () => {
    renderAt('/shipments/import', { user: { ...OPERATOR, role: 'viewer' } });

    expect(await screen.findByRole('heading', { name: 'You do not have access to this page' })).toBeInTheDocument();
  });

  it('gives every role an Insights link and page (A-09)', async () => {
    renderAt('/insights', { user: { ...OPERATOR, role: 'viewer' } });

    expect(await screen.findByRole('heading', { name: 'Insights' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Insights' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows the not-found page for unknown paths', async () => {
    renderAt('/nowhere');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('opens the public tracking page without signing in and without the app navigation (A-05)', async () => {
    renderAt('/t/ABCDEFGH23', { signedIn: false });

    expect(await screen.findByText('Shipment tracking')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/t/ABCDEFGH23');
    expect(screen.queryByRole('link', { name: 'Shipments' })).not.toBeInTheDocument();
  });

  it('sends a signed-out user to /login and remembers the page they wanted', async () => {
    renderAt('/shipments?status=delayed', { signedIn: false });

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/login?next=%2Fshipments%3Fstatus%3Ddelayed');
  });
});
