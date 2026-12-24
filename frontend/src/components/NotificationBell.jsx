import { useCallback, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getDashboardSummary } from '../api/dashboard';
import { useApi } from '../hooks/useApi';
import { useLiveReload } from '../live/LiveUpdatesContext';
import { useDismiss } from '../hooks/useDismiss';
import { formatNumber } from '../utils/format';
import ErrorState from './ErrorState';

// Above this the badge shows "99+" so it stays a small circle.
const BADGE_MAX = 99;

/** "23", or "99+" for big numbers. */
export function badgeText(count) {
  return count > BADGE_MAX ? `${BADGE_MAX}+` : String(count);
}

/**
 * Top-bar bell (IMPLEMENTATION.md E-03): badge = real number of delayed shipments (hidden at 0);
 * the dropdown lists the latest 5 with "View all N". It reuses GET /api/dashboard/summary, the
 * same data as the dashboard's Needs attention panel, so no extra endpoint is needed.
 * Built as a disclosure (button + aria-expanded), which keyboard and screen-reader users know.
 */
export default function NotificationBell() {
  const { data, loading, error, reload } = useApi(getDashboardSummary);
  useLiveReload(reload); // A-10: the badge follows new delays at once
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const panelId = useId();
  // location.key changes on every navigation, also when only the query string changes.
  const { key: locationKey } = useLocation();

  // On every page change: close the dropdown (a link inside it was used, or the user moved on)
  // and fetch fresh numbers, so the badge follows new events without polling.
  // Adjusting state during render is React's recommended pattern for this (same as FilterBar).
  const [lastLocationKey, setLastLocationKey] = useState(locationKey);
  if (locationKey !== lastLocationKey) {
    setLastLocationKey(locationKey);
    setOpen(false);
    reload();
  }

  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, containerRef, buttonRef, close);

  function toggle() {
    if (!open) reload(); // fresh list each time it opens
    setOpen(!open);
  }

  const summary = data?.data;
  const delayed = summary?.totals.delayed ?? 0;
  const label = delayed > 0 ? `Notifications: ${formatNumber(delayed)} delayed shipments` : 'Notifications';

  return (
    <div className="bell" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        className="topbar__button bell__button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6Zm-2 15a2 2 0 0 0 4 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
        {delayed > 0 && (
          <span className="bell__badge" aria-hidden="true">
            {badgeText(delayed)}
          </span>
        )}
      </button>
      {open && (
        <div id={panelId} className="dropdown bell__panel" role="region" aria-label="Delayed shipments">
          <BellContent summary={summary} loading={loading} error={error} onRetry={reload} />
        </div>
      )}
    </div>
  );
}

function BellContent({ summary, loading, error, onRetry }) {
  if (error) {
    return <ErrorState message="Could not load notifications." onRetry={onRetry} />;
  }
  if (!summary) return <p className="bell__message muted">{loading ? 'Loading…' : ''}</p>;

  const { needsAttention, totals } = summary;
  if (needsAttention.length === 0) return <p className="bell__message muted">Nothing is delayed right now.</p>;

  return (
    <>
      <h2 className="bell__title">Delayed shipments</h2>
      <ul className="panel-list">
        {needsAttention.map((item) => (
          <li key={item.id}>
            <Link to={`/shipments/${item.id}`}>{item.shipmentNo}</Link> {item.origin} to {item.destination}
            {item.remarks && <p className="panel-list__note panel-list__note--alert">{item.remarks}</p>}
          </li>
        ))}
      </ul>
      <Link to="/shipments?status=delayed" className="bell__all">
        View all {formatNumber(totals.delayed)}
      </Link>
    </>
  );
}
