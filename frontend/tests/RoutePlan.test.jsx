// Planned routes (ADVANCED_TRACK A-16): progress text, the stops table, the planner form and the map path.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../src/toast/ToastContext';
import RouteProgress, { RouteStopsTable } from '../src/features/shipments/RouteProgress';
import RoutePlanForm from '../src/features/shipments/RoutePlanForm';
import { routeForMap } from '../src/features/shipments/ShipmentDetail';
import {
  fromLocalInputValue,
  initialStops,
  insertStopBeforeLast,
  lateText,
  routeProgressText,
  toLocalInputValue,
  validateStops,
} from '../src/features/shipments/routeRules';
import { clearRoutePlan, saveRoutePlan } from '../src/api/shipments';
import { ApiError } from '../src/api/client';
import { formatDateTime } from '../src/utils/format';

vi.mock('../src/api/shipments', () => ({ saveRoutePlan: vi.fn(), clearRoutePlan: vi.fn() }));
vi.mock('../src/hubs/HubsContext', () => ({
  useHubs: () => ({
    hubs: ['Ahmedabad', 'Delhi', 'Jaipur', 'Mumbai'].map((name, index) => ({ id: index + 1, name, lat: 20, lng: 75 })),
    loading: false,
    error: null,
    reload: vi.fn(),
  }),
}));

const ROUTE = {
  stops: [
    {
      seq: 1,
      hub: 'Delhi',
      plannedArrival: '2026-12-20T04:30:00.000Z',
      actualArrival: '2026-12-20T04:30:00.000Z',
      reached: true,
    },
    {
      seq: 2,
      hub: 'Jaipur',
      plannedArrival: '2026-12-21T04:30:00.000Z',
      actualArrival: '2026-12-21T09:30:00.000Z',
      reached: true,
    },
    { seq: 3, hub: 'Ahmedabad', plannedArrival: '2026-12-22T04:30:00.000Z', actualArrival: null, reached: false },
    { seq: 4, hub: 'Mumbai', plannedArrival: '2026-12-23T04:30:00.000Z', actualArrival: null, reached: false },
  ],
  currentStop: 1,
  predictedArrival: '2026-12-23T09:30:00.000Z',
  lateMinutes: 300,
  atRisk: true,
};

const SHIPMENT = {
  id: 7,
  shipmentNo: 'SHP-1007',
  origin: 'Delhi',
  destination: 'Mumbai',
  status: 'in_transit',
  createdAt: '2026-12-20T04:30:00.000Z',
  expectedDeliveryDate: null,
  route: null,
  events: [],
};

beforeEach(() => {
  saveRoutePlan.mockReset();
  clearRoutePlan.mockReset();
});

describe('route texts and form rules', () => {
  it('describes lateness in hours, calling anything under an hour on schedule', () => {
    expect(lateText(300)).toBe('5 h late');
    expect(lateText(-180)).toBe('3 h early');
    expect(lateText(45)).toBe('on schedule');
  });

  it('writes the progress line for a shipment on the way and for a delivered one', () => {
    expect(routeProgressText(ROUTE, false)).toBe(
      `Stop 2 of 4: Jaipur · Predicted arrival ${formatDateTime(ROUTE.predictedArrival)} · 5 h late`,
    );
    expect(routeProgressText({ ...ROUTE, lateMinutes: 0 }, true)).toBe(
      `All 4 stops done · Arrived ${formatDateTime(ROUTE.predictedArrival)} · on schedule`,
    );
  });

  it('turns local input values into ISO times and back', () => {
    const iso = fromLocalInputValue('2026-12-22T14:30');

    expect(toLocalInputValue(iso)).toBe('2026-12-22T14:30');
  });

  it('starts a new plan from origin to destination, arriving on the ETA day', () => {
    const stops = initialStops({ ...SHIPMENT, expectedDeliveryDate: '2026-12-24' });

    expect(stops.map((stop) => stop.hub)).toEqual(['Delhi', 'Mumbai']);
    expect(stops[1].time).toBe('2026-12-24T18:00');
  });

  it('adds a stop before the destination, halfway between its neighbours', () => {
    const stops = insertStopBeforeLast([
      { hub: 'Delhi', time: '2026-12-20T10:00' },
      { hub: 'Mumbai', time: '2026-12-22T10:00' },
    ]);

    expect(stops).toEqual([
      { hub: 'Delhi', time: '2026-12-20T10:00' },
      { hub: '', time: '2026-12-21T10:00' },
      { hub: 'Mumbai', time: '2026-12-22T10:00' },
    ]);
  });

  it('reports a missing hub, a hub twice and a time out of order under their own fields', () => {
    const errors = validateStops([
      { hub: 'Delhi', time: '2026-12-20T10:00' },
      { hub: '', time: '2026-12-21T10:00' },
      { hub: 'Delhi', time: '2026-12-19T10:00' },
    ]);

    expect(errors).toEqual({
      'stops.1.hub': 'Choose a hub',
      'stops.2.hub': 'Delhi is already on the route',
      'stops.2.plannedArrival': 'Must be after the stop before',
    });
  });
});

describe('RouteProgress', () => {
  it('fills the bar up to the stop reached last and writes out the risk', () => {
    const { container } = render(<RouteProgress route={ROUTE} delivered={false} />);

    expect(container.querySelectorAll('.route-progress__stop--done')).toHaveLength(2);
    expect(screen.getByText(/Stop 2 of 4: Jaipur/)).toBeInTheDocument();
    expect(screen.getByText('At risk: predicted after the ETA')).toBeInTheDocument();
  });

  it('lists planned and actual arrivals, and passed stops without an event', () => {
    const route = { ...ROUTE, stops: ROUTE.stops.map((stop, i) => (i === 2 ? { ...stop, reached: true } : stop)) };
    render(<RouteStopsTable route={route} />);
    const rows = within(screen.getByRole('table', { name: 'Planned route' })).getAllByRole('row');

    expect(rows[2]).toHaveTextContent(`2. Jaipur${formatDateTime(ROUTE.stops[1].plannedArrival)}`);
    expect(rows[3]).toHaveTextContent('Passed (no event)');
    expect(rows[4]).toHaveTextContent('—');
  });
});

describe('RoutePlanForm', () => {
  const renderForm = (shipment = SHIPMENT, handlers = {}) =>
    render(
      <ToastProvider>
        <RoutePlanForm shipment={shipment} onSaved={handlers.onSaved ?? vi.fn()} onCancel={vi.fn()} />
      </ToastProvider>,
    );

  it('saves origin, an added stop and destination with ISO times', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    saveRoutePlan.mockResolvedValue({ data: SHIPMENT });
    renderForm(SHIPMENT, { onSaved });

    await user.click(screen.getByRole('button', { name: 'Add stop' }));
    await user.selectOptions(screen.getByLabelText('Stop 2 hub'), 'Jaipur');
    await user.click(screen.getByRole('button', { name: 'Save route' }));

    const [id, stops] = saveRoutePlan.mock.calls[0];
    expect(id).toBe(7);
    expect(stops.map((stop) => stop.hub)).toEqual(['Delhi', 'Jaipur', 'Mumbai']);
    expect(stops.every((stop) => /Z$/.test(stop.plannedArrival))).toBe(true);
    expect(onSaved).toHaveBeenCalled();
  });

  it('checks the stops before sending and focuses the first problem', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole('button', { name: 'Add stop' }));
    await user.click(screen.getByRole('button', { name: 'Save route' }));

    expect(saveRoutePlan).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Stop 2 hub')).toHaveFocus();
    expect(screen.getByLabelText('Stop 2 hub')).toHaveAccessibleDescription('Choose a hub');
  });

  it('shows a server error under the field it names', async () => {
    const user = userEvent.setup();
    saveRoutePlan.mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Each stop must be planned after the one before it',
        details: [{ field: 'stops.1.plannedArrival', message: 'Each stop must be planned after the one before it' }],
      }),
    );
    renderForm();

    await user.click(screen.getByRole('button', { name: 'Save route' }));

    expect(await screen.findByText('Each stop must be planned after the one before it')).toBeInTheDocument();
    expect(screen.getByLabelText('Planned arrival at Mumbai')).toHaveAttribute('aria-invalid', 'true');
  });

  it('removes a saved route', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    clearRoutePlan.mockResolvedValue(null);
    renderForm({ ...SHIPMENT, route: ROUTE }, { onSaved });

    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Remove route' }));

    expect(clearRoutePlan).toHaveBeenCalledWith(7);
    expect(onSaved).toHaveBeenCalled();
  });

  it('offers no Remove route button while there is no saved route', () => {
    renderForm();

    expect(screen.queryByRole('button', { name: 'Remove route' })).not.toBeInTheDocument();
  });
});

describe('routeForMap with a plan', () => {
  it('draws the planned stops, solid up to the stop reached last', () => {
    expect(routeForMap({ ...SHIPMENT, route: ROUTE })).toMatchObject({
      stops: ['Delhi', 'Jaipur', 'Ahmedabad', 'Mumbai'],
      reached: 1,
    });
  });
});
