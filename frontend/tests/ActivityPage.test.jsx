import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import ActivityPage from '../src/features/activity/ActivityPage';
import { listAuditLogs } from '../src/api/audit';
import { ApiError } from '../src/api/client';
import { formatDateTime } from '../src/utils/format';
import { formatValue, readActivityFilters, toApiQuery } from '../src/features/activity/activityRules';

vi.mock('../src/api/audit', () => ({ listAuditLogs: vi.fn() }));

const entry = (overrides) => ({
  id: 1,
  action: 'shipment.update',
  entityType: 'shipment',
  entityId: 42,
  actor: { id: 2, name: 'Omar Operator' },
  before: { consignee: 'Old Co', version: 1 },
  after: { consignee: 'New Co', version: 2 },
  requestId: 'req-1',
  ip: '127.0.0.1',
  createdAt: '2026-12-21T05:00:00.000Z',
  ...overrides,
});

const page = (data, meta = {}) => ({
  data,
  meta: { page: 1, pageSize: 20, total: data.length, totalPages: 1, ...meta },
});

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.search}</p>;
}

function renderAt(path = '/activity') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ActivityPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listAuditLogs.mockResolvedValue(page([entry()]));
});

describe('Activity page (A-02)', () => {
  it('lists who did what, with a link to the shipment', async () => {
    renderAt();

    const item = await screen.findByRole('listitem');
    expect(item).toHaveTextContent('Shipment edited');
    expect(item).toHaveTextContent('by Omar Operator');
    expect(within(item).getByRole('link', { name: 'Shipment 42' })).toHaveAttribute('href', '/shipments/42');
    expect(listAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 20 }));
  });

  it('opens an entry to show before and after, marking changed fields in words', async () => {
    renderAt();

    await userEvent.click(await screen.findByText('Shipment edited', { selector: '.activity-list__action' }));

    const consigneeRow = screen.getByRole('rowheader', { name: /Consignee/ }).closest('tr');
    expect(consigneeRow).toHaveTextContent('Old Co');
    expect(consigneeRow).toHaveTextContent('New Co');
    expect(consigneeRow).toHaveTextContent('(changed)');
    expect(screen.getByText(/request req-1 · IP 127.0.0.1/)).toBeInTheDocument();
  });

  it('shows a failed sign-in for an unknown account without a user', async () => {
    listAuditLogs.mockResolvedValue(
      page([
        entry({
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: null,
          actor: null,
          before: null,
          after: { reason: 'unknown_email' },
        }),
      ]),
    );
    renderAt();

    const item = await screen.findByRole('listitem');
    expect(item).toHaveTextContent('Failed sign-in');
    expect(item).toHaveTextContent('Unknown account');
    expect(item).toHaveTextContent('no signed-in user');
  });

  it('shows a CSV import as one entry with the shipment range (A-06)', async () => {
    listAuditLogs.mockResolvedValue(
      page([
        entry({
          action: 'shipment.import',
          entityId: null,
          before: null,
          after: { fileName: 'december.csv', count: 120, firstShipmentNo: 'SHP-1301', lastShipmentNo: 'SHP-1420' },
        }),
      ]),
    );
    renderAt();

    const item = await screen.findByRole('listitem');
    expect(item).toHaveTextContent('Shipments imported');
    expect(item).toHaveTextContent('120 shipments (SHP-1301 – SHP-1420)');
  });

  it('names API key and webhook entries as such, not as users (A-15, A-14)', async () => {
    listAuditLogs.mockResolvedValue(
      page([
        entry({
          id: 2,
          action: 'api_key.create',
          entityType: 'api_key',
          entityId: 3,
          before: null,
          after: { name: 'Carrier' },
        }),
        entry({
          id: 3,
          action: 'webhook.create',
          entityType: 'webhook',
          entityId: 2,
          before: null,
          after: { url: 'https://hooks.partner.example/x', events: ['event.added'] },
        }),
      ]),
    );
    renderAt();

    const [key, hook] = await screen.findAllByRole('listitem');
    expect(key).toHaveTextContent('Carrier (API key 3)');
    expect(hook).toHaveTextContent('Webhook added');
    expect(hook).toHaveTextContent('Webhook 2 (https://hooks.partner.example/x)');
  });

  it('filters by action and by date preset through the URL', async () => {
    renderAt();
    await screen.findByRole('listitem');

    await userEvent.selectOptions(screen.getByLabelText('Action'), 'event.add');
    await userEvent.selectOptions(screen.getByLabelText('When'), '7d');

    expect(screen.getByTestId('location')).toHaveTextContent('action=event.add');
    expect(screen.getByTestId('location')).toHaveTextContent('range=7d');
    expect(listAuditLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'event.add', from: expect.any(String), to: expect.any(String) }),
    );
  });

  it("opens one shipment's history from a link, and Show all clears it", async () => {
    renderAt('/activity?entityType=shipment&entityId=42');

    expect(await screen.findByText(/Showing shipment 42 only/)).toBeInTheDocument();
    expect(listAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'shipment', entityId: '42' }));

    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));

    expect(screen.queryByText(/Showing shipment 42 only/)).not.toBeInTheDocument();
    expect(listAuditLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ entityType: undefined, entityId: undefined }),
    );
  });

  it('pages through the results', async () => {
    listAuditLogs.mockResolvedValue(page([entry()], { total: 45, totalPages: 3 }));
    renderAt();

    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));

    expect(listAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
  });

  it('shows an empty message when nothing matches', async () => {
    listAuditLogs.mockResolvedValue(page([]));
    renderAt();

    expect(await screen.findByText('No activity matches these filters.')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    listAuditLogs.mockRejectedValueOnce(new ApiError({ status: 500, code: 'INTERNAL_ERROR', message: 'Server down' }));
    renderAt();

    expect(await screen.findByText(/Could not load the activity log. Server down/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Shipment edited', { selector: '.activity-list__action' })).toBeInTheDocument();
  });
});

describe('activity rules', () => {
  it('ignores unknown or malformed values in the URL', () => {
    const params = new URLSearchParams('action=drop.table&range=99d&entityType=hub&entityId=1&page=-3');
    expect(readActivityFilters(params)).toEqual({ action: '', range: '', entityType: '', entityId: '', page: 1 });
    expect(readActivityFilters(new URLSearchParams('entityType=shipment&entityId=abc')).entityId).toBe('');
  });

  it('turns a date preset into from/to dates for the API', () => {
    const query = toApiQuery(
      { action: '', range: '3d', entityType: '', entityId: '', page: 2 },
      20,
      new Date(2026, 11, 21),
    );
    expect(query).toMatchObject({ from: '2026-12-19', to: '2026-12-21', page: 2, pageSize: 20, action: undefined });
  });

  it('formats values for the before/after table', () => {
    expect(formatValue(null)).toBe('—');
    expect(formatValue(true)).toBe('Yes');
    expect(formatValue(12.5)).toBe('12.5');
    expect(formatValue({ a: 1 })).toBe('{"a":1}');
    const stops = [
      { hub: 'Delhi', plannedArrival: '2026-12-20T04:30:00.000Z' },
      { hub: 'Mumbai', plannedArrival: '2026-12-22T04:30:00.000Z' },
    ];
    expect(formatValue(stops)).toBe(
      `Delhi (${formatDateTime(stops[0].plannedArrival)}) → Mumbai (${formatDateTime(stops[1].plannedArrival)})`,
    );
  });
});
