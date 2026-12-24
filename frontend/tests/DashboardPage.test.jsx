import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import DashboardPage from '../src/features/dashboard/DashboardPage';
import { ToastProvider } from '../src/toast/ToastContext';
import { getDashboardMap, getDashboardSummary } from '../src/api/dashboard';
import { ApiError } from '../src/api/client';

const session = vi.hoisted(() => ({ user: { id: 3, name: 'Vik', role: 'viewer' } }));
vi.mock('../src/auth/AuthContext', () => ({ useAuth: () => ({ user: session.user }) }));
const HUBS = [
  { id: 1, name: 'Delhi', lat: 28.61, lng: 77.21 },
  { id: 2, name: 'Mumbai', lat: 19.08, lng: 72.88 },
  { id: 3, name: 'Kolkata', lat: 22.57, lng: 88.36 },
  { id: 4, name: 'Jaipur', lat: 26.91, lng: 75.79 },
];
vi.mock('../src/hubs/HubsContext', () => ({
  useHubs: () => ({ hubs: HUBS, loading: false, error: null, reload: vi.fn() }),
}));
vi.mock('../src/api/dashboard', () => ({ getDashboardSummary: vi.fn(), getDashboardMap: vi.fn() }));

const days = (counts) =>
  counts.map((count, index) => ({ date: `2026-12-${String(4 + index).padStart(2, '0')}`, count }));

const SUMMARY = {
  totals: { total: 1284, created: 41, inTransit: 312, outForDelivery: 37, delivered: 871, delayed: 23 },
  deliveriesPerDay: days([3, 0, 5, 8, 2, 0, 1, 4, 6, 7, 9, 2, 3, 12]),
  needsAttention: [{ id: 6, shipmentNo: 'SHP-1006', origin: 'Delhi', destination: 'Kolkata', remarks: 'Road closed' }],
  recentActivity: [
    {
      eventId: 90,
      userName: 'Asha',
      shipmentId: 5,
      shipmentNo: 'SHP-1005',
      status: 'delivered',
      location: 'Mumbai',
      eventTime: '2026-12-17T08:00:00.000Z',
    },
  ],
  hubLoad: [
    { hub: 'Mumbai', activeShipments: 91 },
    { hub: 'Delhi', activeShipments: 40 },
  ],
};

const MAP = [
  {
    id: 6,
    shipmentNo: 'SHP-1006',
    origin: 'Delhi',
    destination: 'Kolkata',
    status: 'delayed',
    currentLocation: 'Jaipur',
  },
  {
    id: 7,
    shipmentNo: 'SHP-1007',
    origin: 'Mumbai',
    destination: 'Delhi',
    status: 'in_transit',
    currentLocation: 'Mumbai',
  },
];

function LocationProbe() {
  return <p data-testid="location">{useLocation().pathname}</p>;
}

function renderDashboard() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  session.user = { id: 3, name: 'Vik', role: 'viewer' };
  vi.mocked(getDashboardSummary).mockReset().mockResolvedValue({ data: SUMMARY });
  vi.mocked(getDashboardMap).mockReset().mockResolvedValue({ data: MAP });
});

describe('Live network map', () => {
  it('describes the map in text and draws one pin per shipment, with routes for small counts', async () => {
    const { container } = renderDashboard();

    expect(await screen.findByRole('img', { name: /Map of India with 2 shipments on the move/ })).toBeInTheDocument();
    expect(container.querySelectorAll('.india-map__pin')).toHaveLength(2);
    // origin -> now (solid) and now -> destination (dashed), for each shipment
    expect(container.querySelectorAll('.india-map__route--done')).toHaveLength(1); // SHP-1007 is still at its origin
    expect(container.querySelectorAll('.india-map__route')).toHaveLength(3);
    expect(screen.getByText('SHP-1006, Delhi to Kolkata, Delayed', { selector: 'title' })).toBeInTheDocument();
  });

  it('opens the shipment when its pin is clicked', async () => {
    const { container } = renderDashboard();
    await screen.findByRole('img', { name: /Map of India/ });

    await userEvent.click(container.querySelector('.india-map__pin'));

    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/shipments\/(6|7)$/);
  });

  it('hides routes when more than 30 shipments are shown', async () => {
    const many = Array.from({ length: 31 }, (_, i) => ({ ...MAP[0], id: 100 + i, shipmentNo: `SHP-${100 + i}` }));
    vi.mocked(getDashboardMap).mockResolvedValue({ data: many });
    const { container } = renderDashboard();

    await screen.findByText(/routes hidden when more than 30/);
    expect(container.querySelectorAll('.india-map__route')).toHaveLength(0);
    expect(container.querySelectorAll('.india-map__pin')).toHaveLength(31);
  });

  it('shows its own error with Retry while the numbers stay visible', async () => {
    vi.mocked(getDashboardMap).mockRejectedValueOnce(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }),
    );
    renderDashboard();

    expect(await screen.findByText(/Could not load the map/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Total\s*1,284/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('img', { name: /Map of India/ })).toBeInTheDocument();
  });
});

describe('DashboardPage', () => {
  it('shows the total and one count per status with thousands separators, each linking to the filtered list', async () => {
    renderDashboard();

    expect(await screen.findByRole('link', { name: /Total\s*1,284/ })).toHaveAttribute('href', '/shipments');
    expect(screen.getByRole('link', { name: /Delayed\s*23/ })).toHaveAttribute('href', '/shipments?status=delayed');
    expect(screen.getByRole('link', { name: /In transit\s*312/ })).toBeInTheDocument();
    expect(getDashboardSummary).toHaveBeenCalledTimes(1);
  });

  it('describes the deliveries chart in text and as a table', async () => {
    renderDashboard();

    const chart = await screen.findByRole('img', {
      name: /Deliveries, last 14 days: 62 deliveries in total; most on 17 Dec \(12\)/,
    });
    expect(chart).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Deliveries, last 14 days' });
    expect(within(table).getAllByRole('row')).toHaveLength(15); // header + 14 days
  });

  it('lists status counts with shares, delayed shipments, hub load and recent activity as text', async () => {
    renderDashboard();

    await screen.findByText('Road closed');
    expect(screen.getByText('Out for delivery', { selector: '.chart-legend__item span' })).toBeInTheDocument();
    expect(screen.getByText('(68%)')).toBeInTheDocument(); // 871 of 1284 delivered
    expect(screen.getByRole('link', { name: 'View all 23' })).toHaveAttribute('href', '/shipments?status=delayed');
    expect(screen.getByRole('link', { name: 'SHP-1006' })).toHaveAttribute('href', '/shipments/6');
    expect(screen.getByText('Mumbai', { selector: '.hbars__label' })).toBeInTheDocument();
    expect(screen.getByText('91')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'SHP-1005' })).toBeInTheDocument();
  });

  it('says so when there are no deliveries or delays', async () => {
    vi.mocked(getDashboardSummary).mockResolvedValue({
      data: {
        ...SUMMARY,
        deliveriesPerDay: days(Array(14).fill(0)),
        needsAttention: [],
        totals: { ...SUMMARY.totals, delayed: 0 },
      },
    });
    renderDashboard();

    expect(await screen.findByText('No deliveries yet.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is delayed right now.')).toBeInTheDocument();
  });

  it('shows the New shipment button to operators only', async () => {
    renderDashboard();
    await screen.findByText('Road closed');
    expect(screen.queryByRole('button', { name: 'New shipment' })).not.toBeInTheDocument();
  });

  it('offers New shipment to an operator', async () => {
    session.user = { id: 2, name: 'Asha', role: 'operator' };
    renderDashboard();

    await userEvent.click(await screen.findByRole('button', { name: 'New shipment' }));
    expect(screen.getByRole('dialog', { name: 'New shipment' })).toBeInTheDocument();
  });

  it('shows one error with Retry when the summary cannot be loaded', async () => {
    vi.mocked(getDashboardSummary).mockRejectedValueOnce(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }),
    );
    renderDashboard();

    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Road closed')).toBeInTheDocument();
  });
});
