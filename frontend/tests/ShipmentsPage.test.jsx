import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ShipmentsPage from '../src/features/shipments/ShipmentsPage';
import { ToastProvider } from '../src/toast/ToastContext';
import { SEARCH_DEBOUNCE_MS } from '../src/features/shipments/FilterBar';
import { listShipments } from '../src/api/shipments';

// getShipment never resolves here: opening a row shows the detail panel loading; its own tests are in ShipmentDetail.test.jsx.
// Signed in as a viewer (read-only): no New shipment button or Add event form in these tests.
vi.mock('../src/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 9, name: 'Vik', role: 'viewer' } }) }));
vi.mock('../src/api/shipments', () => ({ listShipments: vi.fn(), getShipment: vi.fn(() => new Promise(() => {})) }));

const shipment = (overrides) => ({
  id: 1,
  shipmentNo: 'SHP-1001',
  origin: 'Bengaluru',
  destination: 'Jaipur',
  consignee: 'Rajesh Textiles',
  weightKg: 420,
  status: 'in_transit',
  expectedDeliveryDate: '2026-12-20',
  ...overrides,
});

function listResponse(rows, total = rows.length, totalPages = 1) {
  return { data: rows, meta: { page: 1, pageSize: 20, total, totalPages } };
}

// Shows the current URL so tests can check what the page wrote into it.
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

const currentUrl = () => screen.getByTestId('location').textContent;
const lastListCall = () => listShipments.mock.calls.filter(([p]) => p.pageSize !== 1).at(-1)[0];

beforeEach(() => {
  listShipments.mockReset();
  listShipments.mockImplementation(async (params) =>
    params.pageSize === 1
      ? listResponse([shipment()], 30)
      : listResponse([shipment(), shipment({ id: 2, shipmentNo: 'SHP-1002', status: 'delivered' })], 2),
  );
});

it('hides Export CSV from a viewer (admins only, E-05)', async () => {
  renderAt('/shipments');

  await screen.findByText('SHP-1001');
  expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
});

describe('ShipmentsPage', () => {
  it('shows rows, the result count, and "Done" as ETA for delivered', async () => {
    renderAt('/shipments');

    expect(await screen.findByRole('link', { name: 'SHP-1001' })).toHaveAttribute('href', '/shipments/1');
    expect(screen.getByText('2 of 30 shipments')).toBeInTheDocument();
    const deliveredRow = screen.getByRole('link', { name: 'SHP-1002' }).closest('tr');
    expect(within(deliveredRow).getByText('Done')).toBeInTheDocument();
  });

  it('reads filters from the URL and sends them to the API', async () => {
    renderAt('/shipments?status=delayed&page=2&sortBy=weightKg&sortDir=asc');
    await screen.findByRole('link', { name: 'SHP-1001' });

    expect(lastListCall()).toMatchObject({
      status: 'delayed',
      page: 2,
      pageSize: 20,
      sortBy: 'weightKg',
      sortDir: 'asc',
    });
    // Sort and page do not affect which quick filter is active.
    expect(screen.getByRole('button', { name: 'Delayed' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('tags at-risk rows next to their status (A-16)', async () => {
    listShipments.mockImplementation(async () =>
      listResponse([shipment({ atRisk: true }), shipment({ id: 2, shipmentNo: 'SHP-1002', atRisk: false })], 2),
    );
    renderAt('/shipments');

    const riskyRow = (await screen.findByRole('link', { name: 'SHP-1001' })).closest('tr');
    expect(within(riskyRow).getByText('At risk')).toBeInTheDocument();
    const otherRow = screen.getByRole('link', { name: 'SHP-1002' }).closest('tr');
    expect(within(otherRow).queryByText('At risk')).not.toBeInTheDocument();
  });

  it('the At risk quick filter writes atRisk=true to the URL and sends it to the API (A-16)', async () => {
    renderAt('/shipments?status=delayed');
    await screen.findByRole('link', { name: 'SHP-1001' });
    expect(lastListCall()).not.toHaveProperty('atRisk');

    await userEvent.click(screen.getByRole('button', { name: 'At risk' }));

    expect(currentUrl()).toBe('/shipments?atRisk=true');
    expect(lastListCall()).toMatchObject({ atRisk: 'true', status: '' });
    expect(screen.getByRole('button', { name: 'At risk' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Delayed' })).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(currentUrl()).toBe('/shipments');
    expect(lastListCall()).not.toHaveProperty('atRisk');
  });

  it('ignores invalid URL values instead of failing', async () => {
    renderAt('/shipments?status=lost&page=-3&sortBy=password');
    await screen.findByRole('link', { name: 'SHP-1001' });

    expect(lastListCall()).toMatchObject({ status: '', page: 1, sortBy: 'createdAt', sortDir: 'desc' });
  });

  it('sorts by a column, then flips direction, with aria-sort', async () => {
    renderAt('/shipments');
    await screen.findByRole('link', { name: 'SHP-1001' });

    await userEvent.click(screen.getByRole('button', { name: /Weight/ }));
    expect(currentUrl()).toBe('/shipments?sortBy=weightKg&sortDir=asc');
    expect(screen.getByRole('columnheader', { name: /Weight/ })).toHaveAttribute('aria-sort', 'ascending');

    await userEvent.click(screen.getByRole('button', { name: /Weight/ }));
    expect(currentUrl()).toBe('/shipments?sortBy=weightKg');
    expect(screen.getByRole('columnheader', { name: /Weight/ })).toHaveAttribute('aria-sort', 'descending');
  });

  it('writes the status filter to the URL and resets to page 1', async () => {
    renderAt('/shipments?page=3');
    await screen.findByRole('link', { name: 'SHP-1001' });

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'delivered');

    expect(currentUrl()).toBe('/shipments?status=delivered');
  });

  it('debounces search before updating the URL', async () => {
    vi.useFakeTimers();
    renderAt('/shipments');
    await act(async () => {}); // let the first fetch settle

    fireEvent.change(screen.getByLabelText('Search shipments'), { target: { value: 'jai' } });
    expect(currentUrl()).toBe('/shipments');

    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    expect(currentUrl()).toBe('/shipments?q=jai');
    vi.useRealTimers();
  });

  it('offers "Clear filters" when nothing matches, and clears the search box', async () => {
    listShipments.mockImplementation(async (params) =>
      params.pageSize === 1 ? listResponse([shipment()], 30) : listResponse([], 0),
    );
    renderAt('/shipments?q=zzz&status=delayed');

    await userEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));

    expect(currentUrl()).toBe('/shipments');
    expect(screen.getByLabelText('Search shipments')).toHaveValue('');
  });

  it('pages forward with Next', async () => {
    listShipments.mockImplementation(async (params) =>
      params.pageSize === 1 ? listResponse([shipment()], 30) : listResponse([shipment()], 30, 2),
    );
    renderAt('/shipments');

    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));

    expect(currentUrl()).toBe('/shipments?page=2');
  });

  it('opens a shipment from the row and keeps the filters in the URL', async () => {
    renderAt('/shipments?status=in_transit');

    const [firstRoute] = await screen.findAllByText('Bengaluru to Jaipur', { selector: 'td' });
    await userEvent.click(firstRoute);

    expect(currentUrl()).toBe('/shipments/1?status=in_transit');
    expect(screen.getByRole('link', { name: 'SHP-1001' }).closest('tr')).toHaveClass('is-selected');
  });

  it('shows an error with Retry when the API fails', async () => {
    listShipments.mockRejectedValue(new Error('Server down'));
    renderAt('/shipments');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load shipments. Server down');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
