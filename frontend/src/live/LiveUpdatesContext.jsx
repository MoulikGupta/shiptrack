import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { getStreamTicket, streamUrl } from '../api/stream';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../toast/ToastContext';
import { LIVE_EVENT_TYPES, RECONNECT_DELAYS_MS, describeLiveEvent } from './liveEvents';

// Live updates (A-10): one event stream for the whole signed-in app. Pages subscribe with
// useLiveUpdate / useLiveReload and reload their own data; the stream never carries the data itself.
const LiveUpdatesContext = createContext(null);

export function LiveUpdatesProvider({ children }) {
  // Created once; pages add and remove their listener functions.
  const [listeners] = useState(() => new Set());
  const { user } = useAuth();
  const showToast = useToast();
  // Read inside the stream callbacks, so a new user object or toast function does not reconnect.
  const latest = useRef({ userId: null, showToast });
  useEffect(() => {
    latest.current = { userId: user?.id ?? null, showToast };
  });

  useEffect(() => {
    // Very old browsers and the test DOM have no EventSource: pages still work, with manual refresh.
    if (typeof EventSource === 'undefined') return undefined;
    let source = null;
    let retryTimer = null;
    let failures = 0;
    let stopped = false;

    const handle = (message) => {
      const event = JSON.parse(message.data);
      for (const listener of listeners) listener(event);
      // Your own changes already show their own toast.
      // No toast for your own change; a partner's API key acting in your name still gets one (A-15).
      const ownChange = event.actorId === latest.current.userId && !event.apiKeyId;
      if (!ownChange) latest.current.showToast(describeLiveEvent(event));
    };

    // The ticket works once, so the browser's own automatic reconnect would always fail:
    // close and connect again with a new ticket, waiting longer after each failure.
    const retry = () => {
      if (stopped) return;
      const delay = RECONNECT_DELAYS_MS[Math.min(failures, RECONNECT_DELAYS_MS.length - 1)];
      failures += 1;
      retryTimer = setTimeout(connect, delay);
    };

    async function connect() {
      try {
        const { data } = await getStreamTicket();
        if (stopped) return;
        source = new EventSource(streamUrl(data.ticket));
        source.onopen = () => {
          failures = 0;
        };
        source.onerror = () => {
          source.close();
          retry();
        };
        for (const type of LIVE_EVENT_TYPES) source.addEventListener(type, handle);
      } catch {
        retry();
      }
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      source?.close();
    };
  }, [listeners]);

  return <LiveUpdatesContext.Provider value={listeners}>{children}</LiveUpdatesContext.Provider>;
}

/**
 * Calls `onEvent(event)` for every live update while the component is shown.
 * Outside a LiveUpdatesProvider (e.g. a page rendered alone in a test) it does nothing.
 * @param {(event: { type, shipmentId?, shipmentNo?, status?, count?, actorId, actorName }) => void} onEvent
 */
export function useLiveUpdate(onEvent) {
  const listeners = useContext(LiveUpdatesContext);
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });
  useEffect(() => {
    if (!listeners) return undefined;
    const listener = (event) => handler.current(event);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, [listeners]);
}

// Several changes close together (e.g. two events added) cause one reload, not one each.
export const LIVE_RELOAD_DELAY_MS = 300;

/**
 * Reloads a view when a matching live update arrives.
 * @param {() => void} reload e.g. useApi's reload
 * @param {(event: object) => boolean} [matches] which events concern this view (default: all)
 */
export function useLiveReload(reload, matches = () => true) {
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useLiveUpdate((event) => {
    if (!matches(event)) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(reload, LIVE_RELOAD_DELAY_MS);
  });
}
