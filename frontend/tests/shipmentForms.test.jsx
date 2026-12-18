import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ShipmentsPage, { EtaCell } from '../src/features/shipments/ShipmentsPage';
import { validateShipment } from '../src/features/shipments/shipmentRules';
import { ToastProvider } from '../src/toast/ToastContext';
import { addEvent, createShipment, getShipment, listShipments, updateShipment } from '../src/api/shipments';
import { ApiError } from '../src/api/client';

// The signed-in user can be changed per test (operator by default).
const session = vi.hoisted(() => ({ user: null }));
vi.mock('../src/auth/AuthContext', () => ({ useAuth: () => ({ user: session.user }) }));
vi.mock('../src/hubs/HubsContext', () => ({
  useHubs: () => ({
    hubs: ['Bengaluru', 'Delhi', 'Jaipur', 'Mumbai'].map((name, index) => ({ id: index + 1, name })),
    loading: false,
    error: null,
    reload: vi.fn(),
  }),
}));
vi.mock('../src/api/shipments', () => ({
  listShipments: vi.fn(),
  getShipment: vi.fn(),
  createShipment: vi.fn(),
  addEvent: vi.fn(),
  updateShipment: vi.fn(),
}));

const OPERATOR = { id: 2, name: 'Asha', role: 'operator' };
const VIEWER = { id: 3, name: 'Vik', role: 'viewer' };

const shipment = (overrides) => ({
  id: 7,
  shipmentNo: 'SHP-1007',
  origin: 'Delhi',
  destination: 'Mumbai',
  consignee: 'Rajesh Textiles',
  weightKg: 12.5,
  status: 'created',
  currentLocation: 'Delhi',
  expectedDeliveryDate: null,
  createdBy: { id: 2, name: 'Asha' },
  createdAt: '2026-12-15T04:30:00.000Z',
  updatedAt: '2026-12-15T04:30:00.000Z',
  events: [{ id: 1, status: 'created', location: 'Delhi', remarks: null, eventTime: '2026-12-15T04:30:00.000Z', createdBy: { id: 2, name: 'Asha' } }],
  ...overrides,
});

// The event form, so its "Status" field is not confused with the list's status filter.
const eventForm = async () => screen.findByRole('form', { name: 'Add tracking event' });

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function renderAt(path) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shipments" element={<ShipmentsPage />} />
          <Route path="/shipments/:id" element={<ShipmentsPage />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  session.user = OPERATOR;
  vi.mocked(listShipments).mockReset().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
  vi.mocked(getShipment).mockReset();
  vi.mocked(createShipment).mockReset();
  vi.mocked(addEvent).mockReset();
  vi.mocked(updateShipment).mockReset();
});

async function fillValidShipment() {
  await userEvent.selectOptions(screen.getByLabelText('Origin'), 'Delhi');
  await userEvent.selectOptions(screen.getByLabelText('Destination'), 'Mumbai');
  await userEvent.type(screen.getByLabelText('Consignee'), '  Rajesh Textiles ');
  await userEvent.type(screen.getByLabelText('Weight (kg)'), '12.5');
}

describe('New shipment', () => {
  it('is offered to operators but not to viewers', async () => {
    const { unmount } = renderAt('/shipments');
    expect(screen.getByRole('button', { name: 'New shipment' })).toBeInTheDocument();
    unmount();

    session.user = VIEWER;
    renderAt('/shipments');
    expect(screen.queryByRole('button', { name: 'New shipment' })).not.toBeInTheDocument();
  });

  it('opens a dialog, checks the fields before sending and focuses the first problem', async () => {
    renderAt('/shipments');
    await userEvent.click(screen.getByRole('button', { name: 'New shipment' }));
    const dialog = screen.getByRole('dialog', { name: 'New shipment' });

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(createShipment).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Origin')).toHaveFocus();
    expect(screen.getByLabelText('Weight (kg)')).toHaveAccessibleDescription('Enter the weight.');
  });

  it('saves, shows a toast, refreshes the list and opens the new shipment', async () => {
    vi.mocked(createShipment).mockResolvedValue({ data: shipment() });
    vi.mocked(getShipment).mockReturnValue(new Promise(() => {}));
    renderAt('/shipments?status=created');
    await userEvent.click(screen.getByRole('button', { name: 'New shipment' }));
    const listCallsBefore = vi.mocked(listShipments).mock.calls.length;

    await fillValidShipment();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(createShipment).toHaveBeenCalledWith({
      origin: 'Delhi', destination: 'Mumbai', consignee: 'Rajesh Textiles', weightKg: 12.5, expectedDeliveryDate: undefined,
    });
    expect(await screen.findByText('Shipment SHP-1007 created')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/shipments/7?status=created'));
    expect(vi.mocked(listShipments).mock.calls.length).toBeGreaterThan(listCallsBefore);
  });

  it('shows the server message under the field it belongs to', async () => {
    vi.mocked(createShipment).mockRejectedValue(new ApiError({
      status: 400, code: 'VALIDATION_ERROR', message: 'Origin "Delhi" is not a known hub',
      details: [{ field: 'origin', message: 'Origin "Delhi" is not a known hub' }],
    }));
    renderAt('/shipments');
    await userEvent.click(screen.getByRole('button', { name: 'New shipment' }));

    await fillValidShipment();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Origin "Delhi" is not a known hub')).toBeInTheDocument();
    expect(screen.getByLabelText('Origin')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('closes with Escape and gives focus back to the button', async () => {
    renderAt('/shipments');
    const openButton = screen.getByRole('button', { name: 'New shipment' });
    await userEvent.click(openButton);

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(openButton).toHaveFocus();
  });
});

describe('validateShipment', () => {
  const valid = { origin: 'Delhi', destination: 'Mumbai', consignee: 'Rajesh', weightKg: '10', expectedDeliveryDate: '' };

  it('applies the F-04 field rules', () => {
    expect(validateShipment(valid)).toEqual({});
    expect(validateShipment({ ...valid, destination: 'Delhi' }).destination).toBe('Destination must differ from origin.');
    expect(validateShipment({ ...valid, consignee: ' A ' }).consignee).toMatch(/2–120/);
    for (const weightKg of ['0', '-1', 'abc', '1e3', '1.234']) {
      expect(validateShipment({ ...valid, weightKg }).weightKg).toBeDefined();
    }
    expect(validateShipment({ ...valid, weightKg: '100001' }).weightKg).toMatch(/at most 100000/);
    expect(validateShipment({ ...valid, expectedDeliveryDate: '2020-01-01' }).expectedDeliveryDate).toMatch(/past/);
  });
});

describe('Add event', () => {
  it('offers only the statuses allowed next and is hidden from viewers', async () => {
    vi.mocked(getShipment).mockResolvedValue({ data: shipment({ status: 'out_for_delivery', currentLocation: 'Mumbai' }) });
    const { unmount } = renderAt('/shipments/7');

    const form = await eventForm();
    const status = within(form).getByLabelText('Status');
    expect(within(status).getAllByRole('option').map((o) => o.textContent)).toEqual(['Delayed', 'Delivered']);
    expect(within(form).getByLabelText('Location')).toHaveValue('Mumbai');
    unmount();

    session.user = VIEWER;
    renderAt('/shipments/7');
    await screen.findByRole('heading', { name: 'SHP-1007' });
    expect(screen.queryByRole('form', { name: 'Add tracking event' })).not.toBeInTheDocument();
  });

  it('shows a notice instead of the form for a delivered shipment', async () => {
    vi.mocked(getShipment).mockResolvedValue({ data: shipment({ status: 'delivered' }) });
    renderAt('/shipments/7');

    expect(await screen.findByText('Delivered. No more events can be added.')).toBeInTheDocument();
  });

  it('requires remarks for a delay before sending', async () => {
    vi.mocked(getShipment).mockResolvedValue({ data: shipment({ status: 'in_transit' }) });
    renderAt('/shipments/7');

    const form = await eventForm();
    await userEvent.selectOptions(within(form).getByLabelText('Status'), 'delayed');
    await userEvent.click(within(form).getByRole('button', { name: 'Add event' }));

    expect(addEvent).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Remarks (required for a delay)')).toHaveFocus();
  });

  it('adds the event, shows a toast and reloads the shipment', async () => {
    vi.mocked(getShipment).mockResolvedValue({ data: shipment() });
    vi.mocked(addEvent).mockResolvedValue({ data: {} });
    renderAt('/shipments/7');

    await userEvent.type(await screen.findByLabelText('Remarks (optional)'), 'Picked up');
    await userEvent.click(screen.getByRole('button', { name: 'Add event' }));

    expect(addEvent).toHaveBeenCalledWith(7, { status: 'in_transit', location: 'Delhi', remarks: 'Picked up' });
    expect(await screen.findByText('Event added to SHP-1007')).toBeInTheDocument();
    expect(vi.mocked(getShipment).mock.calls.length).toBe(2);
  });

  it('shows the server message when someone else changed the status first (409)', async () => {
    vi.mocked(getShipment).mockResolvedValue({ data: shipment({ status: 'in_transit' }) });
    vi.mocked(addEvent).mockRejectedValue(new ApiError({ status: 409, code: 'INVALID_STATUS_TRANSITION', message: 'Cannot change status from Delivered to In transit' }));
    renderAt('/shipments/7');

    await userEvent.click(await screen.findByRole('button', { name: 'Add event' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot change status from Delivered to In transit');
  });
});

describe('Edit shipment', () => {
  async function openDetails(overrides) {
    vi.mocked(getShipment).mockResolvedValue({ data: shipment(overrides) });
    renderAt('/shipments/7');
    await userEvent.click(await screen.findByRole('tab', { name: 'Details' }));
  }

  it('is offered to operators', async () => {
    await openDetails();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('hides Edit from viewers', async () => {
    session.user = VIEWER;
    await openDetails();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('sends only the changed fields, shows a toast and reloads', async () => {
    vi.mocked(updateShipment).mockResolvedValue({ data: {} });
    await openDetails();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));

    const consignee = screen.getByLabelText('Consignee');
    await userEvent.clear(consignee);
    await userEvent.type(consignee, 'Renamed Ltd');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(updateShipment).toHaveBeenCalledWith(7, { consignee: 'Renamed Ltd' });
    expect(await screen.findByText('Shipment updated')).toBeInTheDocument();
    expect(vi.mocked(getShipment).mock.calls.length).toBe(2);
  });

  it('locks origin and destination once the shipment has left', async () => {
    await openDetails({ status: 'in_transit' });
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(screen.getByLabelText('Origin')).toBeDisabled();
    expect(screen.getByLabelText('Destination')).toHaveAccessibleDescription('Locked after the shipment has left its origin.');
  });

  it('does not call the API when nothing changed', async () => {
    await openDetails();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(updateShipment).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });
});

describe('EtaCell', () => {
  it('shows Done, a dash, a date, or the date marked overdue', () => {
    const today = '2026-12-17';
    const cell = (overrides) => render(<EtaCell shipment={shipment(overrides)} today={today} />).container.textContent;

    expect(cell({ status: 'delivered', expectedDeliveryDate: '2026-12-01' })).toBe('Done');
    expect(cell({ expectedDeliveryDate: null })).toBe('—');
    expect(cell({ expectedDeliveryDate: '2026-12-20' })).toBe('20 Dec');
    expect(cell({ expectedDeliveryDate: '2026-12-10' })).toBe('10 Dec (overdue)');
  });
});
