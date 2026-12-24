import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ShipmentsPage from '../src/features/shipments/ShipmentsPage';
import { ToastProvider } from '../src/toast/ToastContext';
import { findDelayedAt, routeForMap } from '../src/features/shipments/ShipmentDetail';
import { getShipment, listShipments } from '../src/api/shipments';
import { ApiError } from '../src/api/client';

// Signed in as a viewer (read-only): no New shipment button or Add event form in these tests.
vi.mock('../src/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 9, name: 'Vik', role: 'viewer' } }) }));
vi.mock('../src/api/shipments', () => ({ listShipments: vi.fn(), getShipment: vi.fn() }));
// The panel draws the route map at the top, so it needs hub positions.
vi.mock('../src/hubs/HubsContext', () => ({
  useHubs: () => ({
    hubs: [
      { id: 1, name: 'Bengaluru', lat: 12.97, lng: 77.59 },
      { id: 2, name: 'Hyderabad', lat: 17.39, lng: 78.49 },
      { id: 3, name: 'Jaipur', lat: 26.91, lng: 75.79 },
    ],
    loading: false,
    error: null,
    reload: vi.fn(),
  }),
}));

const event = (overrides) => ({
  id: 1,
  status: 'created',
  location: 'Bengaluru',
  remarks: null,
  eventTime: '2026-12-15T04:30:00.000Z',
  createdBy: { id: 1, name: 'Sample Admin' },
  ...overrides,
});

// Events newest first, as the API sends them.
const shipmentWithEvents = (overrides) => ({
  id: 1,
  shipmentNo: 'SHP-1001',
  origin: 'Bengaluru',
  destination: 'Jaipur',
  consignee: 'Rajesh Textiles',
  weightKg: 420,
  status: 'in_transit',
  currentLocation: 'Hyderabad',
  expectedDeliveryDate: null,
  createdBy: { id: 1, name: 'Sample Admin' },
  createdAt: '2026-12-15T04:30:00.000Z',
  updatedAt: '2026-12-16T04:30:00.000Z',
  events: [
    event({
      id: 2,
      status: 'in_transit',
      location: 'Hyderabad',
      remarks: 'Picked up',
      eventTime: '2026-12-16T04:30:00.000Z',
    }),
    event({ id: 1 }),
  ],
  ...overrides,
});

function renderAt(path) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shipments" element={<ShipmentsPage />} />
          <Route path="/shipments/:id" element={<ShipmentsPage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

const panel = () => screen.getByRole('complementary', { name: 'Shipment details' });

beforeEach(() => {
  listShipments.mockReset();
  getShipment.mockReset();
  listShipments.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
});

describe('Shipment detail panel', () => {
  it('opens from a deep link without the list and shows header, summary and newest-first timeline', async () => {
    listShipments.mockReturnValue(new Promise(() => {})); // list never loads: the panel must not depend on it
    getShipment.mockResolvedValue({ data: shipmentWithEvents() });
    renderAt('/shipments/1');

    const heading = await screen.findByRole('heading', { name: 'SHP-1001' });
    expect(getShipment).toHaveBeenCalledWith('1');
    // Focus moves in an effect that React may run just after the heading appears, so wait for it
    // (checking once made this test fail now and then under load).
    await waitFor(() => expect(heading).toHaveFocus());
    expect(within(panel()).getByText('Bengaluru to Jaipur for Rajesh Textiles, 420 kg')).toBeInTheDocument();

    const entries = within(screen.getByRole('list', { name: 'Tracking history' })).getAllByRole('listitem');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent('In transit');
    expect(entries[0]).toHaveTextContent('Picked up');
    expect(entries[1]).toHaveTextContent('Created');
    expect(entries[0].querySelector('time')).toHaveAttribute('title', '2026-12-16T04:30:00.000Z');
  });

  it('shows the Details tab with created by and a dash when there is no ETA', async () => {
    getShipment.mockResolvedValue({ data: shipmentWithEvents() });
    renderAt('/shipments/1');

    await userEvent.click(await screen.findByRole('tab', { name: 'Details' }));

    const details = screen.getByRole('tabpanel');
    expect(within(details).getByText('Sample Admin')).toBeInTheDocument();
    expect(within(details).getByText('ETA').nextSibling).toHaveTextContent('—');
  });

  it('Close goes back to the list and keeps the list filters', async () => {
    getShipment.mockResolvedValue({ data: shipmentWithEvents() });
    renderAt('/shipments/1?status=in_transit');

    await screen.findByRole('heading', { name: 'SHP-1001' });
    expect(within(panel()).getByRole('link', { name: 'Close' })).toHaveAttribute(
      'href',
      '/shipments?status=in_transit',
    );
  });

  it('returns keyboard focus to the shipment link in the list after Close', async () => {
    listShipments.mockResolvedValue({
      data: [shipmentWithEvents()],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
    getShipment.mockResolvedValue({ data: shipmentWithEvents() });
    renderAt('/shipments/1');

    await screen.findByRole('heading', { name: 'SHP-1001' });
    await userEvent.click(within(panel()).getByRole('link', { name: 'Close' }));

    expect(screen.getByRole('link', { name: 'SHP-1001' })).toHaveFocus();
    expect(screen.queryByRole('complementary', { name: 'Shipment details' })).not.toBeInTheDocument();
  });

  it('Escape closes the panel and keeps the list filters', async () => {
    listShipments.mockResolvedValue({
      data: [shipmentWithEvents()],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
    getShipment.mockResolvedValue({ data: shipmentWithEvents() });
    renderAt('/shipments/1?status=in_transit');

    await screen.findByRole('heading', { name: 'SHP-1001' });
    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('complementary', { name: 'Shipment details' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('in_transit');
  });

  it('Escape inside a form field does not close the panel', async () => {
    listShipments.mockResolvedValue({
      data: [shipmentWithEvents()],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
    getShipment.mockResolvedValue({ data: shipmentWithEvents() });
    renderAt('/shipments/1');

    await screen.findByRole('heading', { name: 'SHP-1001' });
    await userEvent.click(screen.getByRole('searchbox', { name: 'Search shipments' }));
    await userEvent.keyboard('{Escape}');

    expect(panel()).toBeInTheDocument();
  });

  it('shows "Shipment not found" with a link back for an unknown id', async () => {
    getShipment.mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Shipment not found' }));
    renderAt('/shipments/999');

    expect(await screen.findByRole('heading', { name: 'Shipment not found' })).toBeInTheDocument();
    expect(within(panel()).getByRole('link', { name: 'Back to shipments' })).toHaveAttribute('href', '/shipments');
  });

  it('treats a non-numeric id (400) as not found', async () => {
    getShipment.mockRejectedValue(new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'Invalid id' }));
    renderAt('/shipments/abc');

    expect(await screen.findByRole('heading', { name: 'Shipment not found' })).toBeInTheDocument();
  });

  it('shows an error with Retry for other failures, and Retry loads again', async () => {
    getShipment
      .mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }))
      .mockResolvedValue({ data: shipmentWithEvents() });
    renderAt('/shipments/1');

    await userEvent.click(await within(await screen.findByRole('alert')).findByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'SHP-1001' })).toBeInTheDocument();
    expect(getShipment).toHaveBeenCalledTimes(2);
  });

  it('flags a delayed shipment at the last step it reached', async () => {
    const events = [
      event({ id: 3, status: 'delayed', location: 'Nagpur', remarks: 'Road closed' }),
      event({ id: 2, status: 'out_for_delivery', location: 'Nagpur' }),
      event({ id: 1 }),
    ];
    getShipment.mockResolvedValue({ data: shipmentWithEvents({ status: 'delayed', events }) });
    renderAt('/shipments/1');

    await screen.findByRole('heading', { name: 'SHP-1001' });
    const current = within(screen.getByRole('list', { name: 'Shipment progress' }))
      .getAllByRole('listitem')
      .find((step) => step.getAttribute('aria-current') === 'step');
    expect(current).toHaveTextContent('Out for delivery · Delayed');
  });
});

describe('findDelayedAt', () => {
  it('returns the newest non-delayed status, or undefined when there is none', () => {
    expect(findDelayedAt([{ status: 'delayed' }, { status: 'delayed' }, { status: 'in_transit' }])).toBe('in_transit');
    expect(findDelayedAt([{ status: 'delayed' }])).toBeUndefined();
  });
});

describe('routeForMap', () => {
  const event = (status, location) => ({ status, location });
  const base = { id: 1, shipmentNo: 'SHP-1', origin: 'Delhi', destination: 'Kolkata' };

  it('goes origin -> each new location -> destination, with the current stop marked', () => {
    // events come newest first from the API
    const route = routeForMap({
      ...base,
      status: 'delayed',
      events: [
        event('delayed', 'Lucknow'),
        event('in_transit', 'Lucknow'),
        event('in_transit', 'Agra'),
        event('created', 'Delhi'),
      ],
    });

    expect(route.stops).toEqual(['Delhi', 'Agra', 'Lucknow', 'Kolkata']);
    expect(route.reached).toBe(2);
  });

  it('ends at the destination once delivered (everything travelled)', () => {
    const route = routeForMap({
      ...base,
      status: 'delivered',
      events: [event('delivered', 'Kolkata'), event('in_transit', 'Patna'), event('created', 'Delhi')],
    });

    expect(route.stops).toEqual(['Delhi', 'Patna', 'Kolkata']);
    expect(route.reached).toBe(2);
  });

  it('starts at the origin when nothing has happened yet', () => {
    const route = routeForMap({ ...base, status: 'created', events: [event('created', 'Delhi')] });

    expect(route.stops).toEqual(['Delhi', 'Kolkata']);
    expect(route.reached).toBe(0);
  });
});
