import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TrackingPage from '../src/pages/TrackingPage';
import { getPublicTracking } from '../src/api/tracking';
import { ApiError } from '../src/api/client';

vi.mock('../src/api/tracking', () => ({ getPublicTracking: vi.fn() }));

const publicView = (overrides) => ({
  shipmentNo: 'SHP-1042',
  status: 'in_transit',
  origin: 'Delhi',
  destination: 'Mumbai',
  expectedDeliveryDate: null,
  proofOfDelivery: false,
  events: [
    { status: 'in_transit', location: 'Jaipur', eventTime: '2026-12-20T05:00:00.000Z' },
    { status: 'created', location: 'Delhi', eventTime: '2026-12-19T05:00:00.000Z' },
  ],
  places: [
    { name: 'Delhi', lat: 28.61, lng: 77.21 },
    { name: 'Jaipur', lat: 26.91, lng: 75.79 },
    { name: 'Mumbai', lat: 19.08, lng: 72.88 },
  ],
  ...overrides,
});

function renderAt(code = 'ABCDEFGH23') {
  return render(
    <MemoryRouter initialEntries={[`/t/${code}`]}>
      <Routes>
        <Route path="/t/:code" element={<TrackingPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getPublicTracking.mockResolvedValue({ data: publicView() });
});

describe('Public tracking page (A-05)', () => {
  it('shows the status, progress, route and history for the code in the URL', async () => {
    renderAt('ABCDEFGH23');

    expect(await screen.findByRole('heading', { name: 'SHP-1042' })).toBeInTheDocument();
    expect(getPublicTracking).toHaveBeenCalledWith('ABCDEFGH23');
    expect(screen.getByText('Delhi to Mumbai')).toBeInTheDocument();
    expect(screen.getByText(/Step 2 of 4: In transit/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Route map of SHP-1042: Delhi → Jaipur → Mumbai/ })).toBeInTheDocument();
    const history = screen.getByRole('list', { name: 'Tracking history' });
    expect(history).toHaveTextContent('In transit, Jaipur');
    expect(history).toHaveTextContent('Created, Delhi');
  });

  it('says proof of delivery was recorded, without any detail (A-12)', async () => {
    getPublicTracking.mockResolvedValue({ data: publicView({ status: 'delivered', proofOfDelivery: true }) });
    renderAt();

    expect(await screen.findByText('Proof of delivery recorded')).toBeInTheDocument();
  });

  it('shows no proof-of-delivery line when there is none', async () => {
    renderAt();
    await screen.findByRole('heading', { name: 'SHP-1042' });

    expect(screen.queryByText('Proof of delivery recorded')).not.toBeInTheDocument();
  });

  it('asks search engines not to index the page', async () => {
    const { unmount } = renderAt();
    await screen.findByRole('heading', { name: 'SHP-1042' });

    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    unmount();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it('says plainly when the code does not match a shipment', async () => {
    getPublicTracking.mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: 'No shipment found' }));
    renderAt('WRONGCODE1');

    expect(await screen.findByRole('heading', { name: 'We could not find this shipment' })).toBeInTheDocument();
  });

  it('explains the rate limit and offers a retry', async () => {
    getPublicTracking
      .mockRejectedValueOnce(new ApiError({ status: 429, code: 'RATE_LIMITED', message: 'Too many' }))
      .mockResolvedValueOnce({ data: publicView() });
    renderAt();

    expect(await screen.findByText(/Too many lookups from your network/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('heading', { name: 'SHP-1042' })).toBeInTheDocument();
  });

  it('shows other errors with a retry', async () => {
    getPublicTracking.mockRejectedValue(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }),
    );
    renderAt();

    expect(
      await screen.findByText(/Could not load the tracking details. Cannot reach the server./),
    ).toBeInTheDocument();
  });
});
