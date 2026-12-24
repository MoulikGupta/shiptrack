import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import DashboardPage from '../src/features/dashboard/DashboardPage';
import { ToastProvider } from '../src/toast/ToastContext';
import { getDashboardMap, getDashboardSummary, getHubActivity } from '../src/api/dashboard';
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
vi.mock('../src/api/dashboard', () => ({
  getDashboardSummary: vi.fn(),
  getDashboardMap: vi.fn(),
  getHubActivity: vi.fn(),
}));

const days = (counts) =>
  counts.map((count, index) => ({ date: `2026-12-${String(4 + index).padStart(2, '0')}`, count }));

const SUMMARY = {
  totals: { total: 1284, created: 41, inTransit: 312, outForDelivery: 37, delivered: 871, delayed: 23 },
  deliveriesPerDay: days([3, 0, 5, 8, 2, 0, 1, 4, 6, 7, 9, 2, 3, 12]),
  needsAttention: [{ id: 6, shipmentNo: 'SHP-1006', origin: 'Delhi', destination: 'Kolkata', remarks: 'Road closed' }],
  atRisk: { total: 0, items: [] },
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
    expectedDeliveryDate: '2026-12-20',
  },
  {
    id: 7,
    shipmentNo: 'SHP-1007',
    origin: 'Mumbai',
    destination: 'Delhi',
    status: 'in_transit',
    currentLocation: 'Mumbai',
    expectedDeliveryDate: null,
  },
];

const pin = (container, id) => container.querySelector(`[data-pin-id="${id}"]`);
const card = (container) => container.querySelector('.map-card');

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
  vi.mocked(getHubActivity).mockReset().mockResolvedValue({ data: [] });
});

describe('Live network map', () => {
  it('describes the map in text and draws one pin per shipment, with routes for small counts', async () => {
    const { container } = renderDashboard();

    expect(await screen.findByRole('img', { name: /Map of India with 2 shipments on the move/ })).toBeInTheDocument();
    expect(container.querySelectorAll('.india-map__pin')).toHaveLength(2);
    // origin -> now (solid) and now -> destination (dashed), for each shipment
    expect(container.querySelectorAll('.india-map__route--done')).toHaveLength(1); // SHP-1007 is still at its origin
    expect(container.querySelectorAll('.india-map__route')).toHaveLength(3);
    // Hovering a pin shows its card: number, route, status and where it is, ETA.
    await userEvent.hover(pin(container, 6));
    expect(card(container)).toHaveTextContent('SHP-1006');
    expect(card(container)).toHaveTextContent('Delhi to Kolkata');
    expect(card(container)).toHaveTextContent(/Delayed at Jaipur · ETA 20 Dec/);
    await userEvent.unhover(pin(container, 6));
    expect(card(container)).toBeNull();
  });

  it('rings at-risk pins in red and says so in the pin title and the note (A-16)', async () => {
    vi.mocked(getDashboardMap).mockResolvedValue({
      data: [
        { ...MAP[0], atRisk: true },
        { ...MAP[1], atRisk: false },
      ],
    });
    const { container } = renderDashboard();
    await screen.findByRole('img', { name: /Map of India/ });

    expect(container.querySelectorAll('.india-map__risk-ring')).toHaveLength(1);
    await userEvent.hover(pin(container, 6));
    expect(card(container)).toHaveTextContent('At risk: predicted after the ETA');
    expect(screen.getByText(/1 at risk \(red ring\)\./)).toBeInTheDocument();
  });

  it('is one tab stop: arrow keys select pins west to east, the card and live region describe it, Enter opens it', async () => {
    const { container } = renderDashboard();
    await screen.findByRole('img', { name: /Map of India/ });
    const map = screen.getByRole('group', { name: 'Network map' });

    map.focus();
    await userEvent.keyboard('{ArrowRight}');
    // Mumbai (SHP-1007) is west of Jaipur (SHP-1006).
    expect(pin(container, 7)).toHaveClass('india-map__pin--selected');
    expect(card(container)).toHaveTextContent('SHP-1007');
    expect(screen.getByText(/^SHP-1007, Mumbai to Delhi, In transit at Mumbai · No ETA$/)).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    expect(pin(container, 6)).toHaveClass('india-map__pin--selected');
    await userEvent.keyboard('{ArrowRight}'); // wraps round
    expect(pin(container, 7)).toHaveClass('india-map__pin--selected');

    await userEvent.keyboard('{Enter}');
    expect(await screen.findByTestId('location')).toHaveTextContent('/shipments/7');
  });

  it('zooms in and out with the buttons and the keyboard, never past the whole map', async () => {
    const { container } = renderDashboard();
    await screen.findByRole('img', { name: /Map of India/ });
    const viewBox = () => container.querySelector('svg.india-map').getAttribute('viewBox');

    expect(viewBox()).toBe('0 0 460 505');
    await userEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(viewBox()).toBe('0 0 460 505');

    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const [, , width] = viewBox().split(' ').map(Number);
    expect(width).toBeCloseTo(460 / 1.5);

    screen.getByRole('group', { name: 'Network map' }).focus();
    await userEvent.keyboard('0');
    expect(viewBox()).toBe('0 0 460 505');
    await userEvent.keyboard('+');
    expect(viewBox()).not.toBe('0 0 460 505');
    await userEvent.click(screen.getByRole('button', { name: 'Show the whole map' }));
    expect(viewBox()).toBe('0 0 460 505');
  });

  it('status chips hide and show pins, and the note says how many are shown', async () => {
    const { container } = renderDashboard();
    await screen.findByRole('img', { name: /Map of India/ });
    const delayedChip = screen.getByRole('button', { name: 'Delayed 1' });
    expect(delayedChip).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(delayedChip);

    expect(delayedChip).toHaveAttribute('aria-pressed', 'false');
    expect(pin(container, 6)).toBeNull();
    expect(pin(container, 7)).not.toBeNull();
    expect(screen.getByText(/2 most recently updated shipments on the move \(1 shown\)/)).toBeInTheDocument();

    await userEvent.click(delayedChip);
    expect(pin(container, 6)).not.toBeNull();
  });

  it('draws hub heat that grows with events today, with a card per hub', async () => {
    vi.mocked(getHubActivity).mockResolvedValue({
      data: [
        { hub: 'Mumbai', eventsToday: 4, shipmentsHere: 1 },
        { hub: 'Jaipur', eventsToday: 1, shipmentsHere: 1 },
        { hub: 'Atlantis', eventsToday: 9, shipmentsHere: 0 }, // not a known hub: ignored
      ],
    });
    const { container } = renderDashboard();
    await screen.findByRole('img', { name: /Map of India/ });
    await vi.waitFor(() => expect(container.querySelectorAll('.india-map__heat')).toHaveLength(2));

    const radius = (hub) => Number(container.querySelector(`[data-hub="${hub}"] .india-map__heat`).getAttribute('r'));
    expect(radius('Mumbai')).toBeGreaterThan(radius('Jaipur'));

    await userEvent.hover(container.querySelector('[data-hub="Mumbai"]'));
    expect(card(container)).toHaveTextContent('Mumbai');
    expect(card(container)).toHaveTextContent('1 shipment here now');
    expect(card(container)).toHaveTextContent('4 events today');
  });

  it('still shows the map when hub activity cannot be loaded', async () => {
    vi.mocked(getHubActivity).mockRejectedValue(new Error('boom'));
    const { container } = renderDashboard();

    expect(await screen.findByRole('img', { name: /Map of India/ })).toBeInTheDocument();
    expect(container.querySelectorAll('.india-map__pin')).toHaveLength(2);
    expect(container.querySelector('.india-map__heat')).toBeNull();
  });

  it('moves a dot towards the next hub for shipments on their way, not for delayed ones', async () => {
    const { container } = renderDashboard();
    await screen.findByRole('img', { name: /Map of India/ });

    // SHP-1007 is in transit at Mumbai, heading to Delhi; SHP-1006 is delayed.
    expect(container.querySelectorAll('.india-map__mover')).toHaveLength(1);
    expect(container.querySelector('.india-map__mover animateMotion')).toHaveAttribute('repeatCount', 'indefinite');
  });

  it('does not move dots when the user prefers reduced motion', async () => {
    const matchMedia = vi.fn((query) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('matchMedia', matchMedia);
    try {
      const { container } = renderDashboard();
      await screen.findByRole('img', { name: /Map of India/ });

      expect(container.querySelector('.india-map__mover')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('fans out pins at the same hub so each one can be pointed at', async () => {
    vi.mocked(getDashboardMap).mockResolvedValue({
      data: [MAP[1], { ...MAP[1], id: 8, shipmentNo: 'SHP-1008' }, { ...MAP[1], id: 9, shipmentNo: 'SHP-1009' }],
    });
    const { container } = renderDashboard();
    await screen.findByRole('img', { name: /Map of India/ });

    const transforms = [7, 8, 9].map((id) => pin(container, id).style.transform);
    expect(new Set(transforms).size).toBe(3);

    await userEvent.hover(pin(container, 9));
    expect(card(container)).toHaveTextContent('SHP-1009');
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
  it('lists at-risk shipments under Needs attention with predicted time, ETA and a link to the filtered list (A-16)', async () => {
    const item = {
      id: 8,
      shipmentNo: 'SHP-1008',
      origin: 'Pune',
      destination: 'Delhi',
      expectedDeliveryDate: '2026-12-20',
      predictedArrival: '2026-12-22T06:30:00.000Z',
      lateMinutes: 3000,
    };
    vi.mocked(getDashboardSummary).mockResolvedValue({ data: { ...SUMMARY, atRisk: { total: 7, items: [item] } } });
    renderDashboard();

    expect(await screen.findByRole('heading', { name: /At risk/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View all 7' })).toHaveAttribute('href', '/shipments?atRisk=true');
    expect(screen.getByRole('link', { name: 'SHP-1008' })).toHaveAttribute('href', '/shipments/8');
    expect(screen.getByText(/^Predicted .*, ETA 20 Dec 2026$/)).toBeInTheDocument();
    // The delayed list and its own "View all" are unchanged.
    expect(screen.getByRole('link', { name: 'View all 23' })).toHaveAttribute('href', '/shipments?status=delayed');
  });

  it('shows no At risk section when nothing is at risk', async () => {
    renderDashboard();
    await screen.findByText('Road closed');

    expect(screen.queryByRole('heading', { name: /At risk/ })).not.toBeInTheDocument();
  });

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
