import { useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { listAuditLogs } from '../../api/audit';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import Pagination from '../../components/Pagination';
import Skeleton from '../../components/Skeleton';
import { useApi } from '../../hooks/useApi';
import { usePageTitle } from '../../hooks/usePageTitle';
import { DATE_RANGES } from '../../utils/dateRange';
import { formatDateTime, formatRelativeTime } from '../../utils/format';
import ChangeDetails from './ChangeDetails';
import { ACTION_LABELS, readActivityFilters, toApiQuery } from './activityRules';

const PAGE_SIZE = 20;

// "Shipment 42" as a link to its panel, "Asha (user 7)", "Carrier (API key 3)" or "Webhook 2 (https://…)".
function EntityLabel({ entry }) {
  // A CSV import (A-06) is one entry for many shipments.
  if (entry.entityType === 'shipment' && entry.entityId === null && entry.after?.count) {
    return (
      <span>{`${entry.after.count} shipments (${entry.after.firstShipmentNo} – ${entry.after.lastShipmentNo})`}</span>
    );
  }
  if (entry.entityId === null) return <span className="muted">Unknown account</span>;
  if (entry.entityType === 'shipment') {
    const number = entry.after?.shipmentNo;
    return <Link to={`/shipments/${entry.entityId}`}>{number ?? `Shipment ${entry.entityId}`}</Link>;
  }
  if (entry.entityType === 'webhook') {
    const url = entry.after?.url ?? entry.before?.url;
    return <span>{url ? `Webhook ${entry.entityId} (${url})` : `Webhook ${entry.entityId}`}</span>;
  }
  const name = entry.after?.name ?? entry.before?.name;
  const kind = entry.entityType === 'api_key' ? 'API key' : 'user';
  return (
    <span>{name ? `${name} (${kind} ${entry.entityId})` : `${kind === 'user' ? 'User' : kind} ${entry.entityId}`}</span>
  );
}

/**
 * Activity log (ADVANCED_TRACK A-02), admin only (the route is wrapped in RequireRole):
 * who changed what and when, newest first, with a before/after view per entry.
 * Filters live in the URL, so a link from a shipment can open its history directly.
 */
export default function ActivityPage() {
  usePageTitle('Activity');
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readActivityFilters(params), [params]);
  const fetchEntries = useCallback(() => listAuditLogs(toApiQuery(filters, PAGE_SIZE)), [filters]);
  const { data, loading, error, reload } = useApi(fetchEntries);
  const entries = data?.data ?? null;

  // Any change other than the page itself goes back to page 1.
  function updateFilters(changes) {
    const next = { ...filters, page: 1, ...changes };
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) {
      if (value !== '' && !(key === 'page' && value === 1)) query.set(key, String(value));
    }
    setParams(query);
  }

  let body;
  if (error && !entries) {
    body = <ErrorState message={`Could not load the activity log. ${error.message}`} onRetry={reload} />;
  } else if (!entries) {
    body = (
      <div aria-busy="true">
        <span className="visually-hidden">Loading activity…</span>
        <Skeleton height={48} />
        <Skeleton height={48} />
      </div>
    );
  } else if (entries.length === 0) {
    body = <EmptyState message="No activity matches these filters." />;
  } else {
    body = (
      <ol className="activity-list" aria-busy={loading}>
        {entries.map((entry) => (
          <li key={entry.id} className="activity-list__item">
            <details>
              <summary className="activity-list__summary">
                <span className="activity-list__action">{ACTION_LABELS[entry.action] ?? entry.action}</span>
                <EntityLabel entry={entry} />
                <span className="muted">
                  {entry.actor ? `by ${entry.actor.name}` : 'no signed-in user'}
                  {entry.apiKey && ` via API key ${entry.apiKey.name}`}
                </span>
                <time
                  className="activity-list__time muted"
                  dateTime={entry.createdAt}
                  title={formatDateTime(entry.createdAt)}
                >
                  {formatRelativeTime(entry.createdAt)}
                </time>
              </summary>
              <div className="activity-list__details">
                <ChangeDetails before={entry.before} after={entry.after} />
                <p className="muted activity-list__meta">
                  {formatDateTime(entry.createdAt)} · request {entry.requestId ?? '—'} · IP {entry.ip ?? '—'}
                </p>
              </div>
            </details>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <section>
      <div className="page__header">
        <div>
          <h1 className="page__title">Activity</h1>
          <p className="page__subtitle">Who changed what, and when. Open an entry to see before and after.</p>
        </div>
      </div>
      <div className="card card--flush">
        <div className="filter-bar" role="search">
          <label className="filter-bar__field">
            <span className="visually-hidden">Action</span>
            <select value={filters.action} onChange={(event) => updateFilters({ action: event.target.value })}>
              <option value="">All actions</option>
              {Object.entries(ACTION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="filter-bar__field">
            <span className="visually-hidden">When</span>
            <select value={filters.range} onChange={(event) => updateFilters({ range: event.target.value })}>
              <option value="">Any time</option>
              {DATE_RANGES.map((range) => (
                <option key={range.key} value={range.key}>
                  {range.label}
                </option>
              ))}
            </select>
          </label>
          {filters.entityId && (
            <p className="activity-filters__entity">
              Showing {filters.entityType} {filters.entityId} only.{' '}
              <button type="button" className="button" onClick={() => updateFilters({ entityType: '', entityId: '' })}>
                Show all
              </button>
            </p>
          )}
        </div>
        <div className="activity-body">{body}</div>
      </div>
      {data?.meta?.totalPages > 1 && (
        <Pagination
          page={filters.page}
          totalPages={data.meta.totalPages}
          onPageChange={(page) => updateFilters({ page })}
        />
      )}
    </section>
  );
}
