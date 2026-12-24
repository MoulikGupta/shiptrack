import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { LiveUpdatesProvider, LIVE_RELOAD_DELAY_MS, useLiveReload } from '../src/live/LiveUpdatesContext';
import { RECONNECT_DELAYS_MS, describeLiveEvent } from '../src/live/liveEvents';
import { getStreamTicket } from '../src/api/stream';
import { ToastProvider } from '../src/toast/ToastContext';

vi.mock('../src/api/stream', () => ({
  getStreamTicket: vi.fn(),
  streamUrl: (ticket) => `/api/stream?ticket=${ticket}`,
}));
vi.mock('../src/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, name: 'Me' } }) }));

// A stand-in for the browser's EventSource that the test controls.
class FakeEventSource {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.handlers = {};
    this.closed = false;
    FakeEventSource.instances.push(this);
  }
  addEventListener(type, handler) {
    this.handlers[type] = handler;
  }
  close() {
    this.closed = true;
  }
  emit(type, data) {
    this.handlers[type]({ data: JSON.stringify({ type, ...data }) });
  }
}

const latestSource = () => FakeEventSource.instances.at(-1);

function Watcher({ reload, matches }) {
  useLiveReload(reload, matches);
  return null;
}

function renderLive(props) {
  return render(
    <ToastProvider>
      <LiveUpdatesProvider>
        <Watcher {...props} />
      </LiveUpdatesProvider>
    </ToastProvider>,
  );
}

// Lets the ticket request (a resolved promise) finish.
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  let n = 0;
  getStreamTicket.mockReset();
  getStreamTicket.mockImplementation(() => Promise.resolve({ data: { ticket: `ticket-${(n += 1)}` } }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('describeLiveEvent', () => {
  it('names who changed what', () => {
    expect(describeLiveEvent({ type: 'event.added', shipmentNo: 'SHP-1', status: 'delayed', actorName: 'Asha' })).toBe(
      'SHP-1 is now Delayed (Asha)',
    );
    expect(describeLiveEvent({ type: 'shipments.imported', count: 1, actorName: 'Asha' })).toBe(
      'Asha imported 1 shipment',
    );
    expect(describeLiveEvent({ type: 'shipment.updated', shipmentNo: 'SHP-2', actorName: 'Omar' })).toBe(
      'Omar edited SHP-2',
    );
  });
});

describe('LiveUpdatesProvider (A-10)', () => {
  it('opens the stream with a fresh ticket', async () => {
    renderLive({ reload: vi.fn() });
    await flush();

    expect(latestSource().url).toBe('/api/stream?ticket=ticket-1');
  });

  it('reloads once for several matching events close together', async () => {
    const reload = vi.fn();
    renderLive({ reload, matches: (event) => event.shipmentId === 7 });
    await flush();

    act(() => {
      latestSource().emit('event.added', { shipmentId: 7, shipmentNo: 'SHP-7', status: 'in_transit', actorId: 2 });
      latestSource().emit('shipment.updated', { shipmentId: 7, shipmentNo: 'SHP-7', actorId: 2 });
      latestSource().emit('event.added', { shipmentId: 8, shipmentNo: 'SHP-8', status: 'in_transit', actorId: 2 });
    });
    await act(() => vi.advanceTimersByTimeAsync(LIVE_RELOAD_DELAY_MS));

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("shows a toast for someone else's change but not for my own", async () => {
    renderLive({ reload: vi.fn() });
    await flush();

    act(() =>
      latestSource().emit('event.added', { shipmentNo: 'SHP-9', status: 'delivered', actorId: 1, actorName: 'Me' }),
    );
    expect(screen.queryByText(/SHP-9/)).not.toBeInTheDocument();
    act(() =>
      latestSource().emit('event.added', { shipmentNo: 'SHP-9', status: 'delivered', actorId: 2, actorName: 'Asha' }),
    );

    expect(screen.getByText('SHP-9 is now Delivered (Asha)')).toBeInTheDocument();
  });

  it('shows a toast when a partner API key acted in my name (A-15)', async () => {
    renderLive({ reload: vi.fn() });
    await flush();

    act(() =>
      latestSource().emit('event.added', {
        shipmentNo: 'SHP-10',
        status: 'in_transit',
        actorId: 1,
        actorName: 'BlueDart (API key)',
        apiKeyId: 4,
      }),
    );

    expect(screen.getByText('SHP-10 is now In transit (BlueDart (API key))')).toBeInTheDocument();
  });

  it('reconnects with a new ticket after the stream drops, waiting longer each time', async () => {
    renderLive({ reload: vi.fn() });
    await flush();

    act(() => latestSource().onerror());
    expect(latestSource().closed).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[0]));
    expect(latestSource().url).toBe('/api/stream?ticket=ticket-2');

    act(() => latestSource().onerror());
    await act(() => vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[0]));
    expect(FakeEventSource.instances).toHaveLength(2); // second wait is longer
    await act(() => vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[1]));
    expect(latestSource().url).toBe('/api/stream?ticket=ticket-3');
  });

  it('keeps trying when the ticket request fails', async () => {
    getStreamTicket.mockRejectedValueOnce(new Error('offline'));
    renderLive({ reload: vi.fn() });
    await flush();
    expect(FakeEventSource.instances).toHaveLength(0);

    await act(() => vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[0]));

    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('closes the stream when the signed-in area goes away', async () => {
    const { unmount } = renderLive({ reload: vi.fn() });
    await flush();

    unmount();

    expect(latestSource().closed).toBe(true);
  });
});
