import { useCallback, useState } from 'react';
import { listDeliveries, redeliverWebhook } from '../../api/webhooks';
import DataTable from '../../components/DataTable';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { useApi } from '../../hooks/useApi';
import { useToast } from '../../toast/ToastContext';
import { formatDateTime } from '../../utils/format';
import { DELIVERY_STATUS_LABELS } from './webhookRules';

const NO_SORT = { by: '', dir: 'asc' };
const PAGE_SIZE = 20;

/**
 * The latest deliveries of one endpoint (A-14): status, attempts, the receiver's last answer, and a
 * Redeliver button for delivered or failed ones (queued ones are still being tried).
 * @param {{ endpoint: { id, url } }} props
 */
export default function DeliveriesPanel({ endpoint }) {
  const fetchDeliveries = useCallback(() => listDeliveries(endpoint.id, { pageSize: PAGE_SIZE }), [endpoint.id]);
  const { data, loading, error, reload } = useApi(fetchDeliveries);
  const showToast = useToast();
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');
  const rows = data?.data ?? null;

  async function redeliver(delivery) {
    setBusyId(delivery.id);
    setActionError('');
    try {
      await redeliverWebhook(delivery.id);
      showToast(`Delivery ${delivery.id} queued again`);
      reload();
    } catch (failure) {
      setActionError(`Could not redeliver ${delivery.id}: ${failure.message}`);
    } finally {
      setBusyId(null);
    }
  }

  const columns = [
    { key: 'id', header: 'Delivery', render: (d) => <code>{d.id}</code> },
    { key: 'event', header: 'Event', render: (d) => <code>{d.eventType}</code> },
    {
      key: 'status',
      header: 'Status',
      render: (d) => (
        <span className={`delivery-status delivery-status--${d.status}`}>{DELIVERY_STATUS_LABELS[d.status]}</span>
      ),
    },
    { key: 'attempts', header: 'Attempts', render: (d) => d.attempts },
    {
      key: 'last',
      header: 'Last answer',
      render: (d) => d.lastError ?? (d.lastStatusCode ? `HTTP ${d.lastStatusCode}` : '—'),
    },
    {
      key: 'when',
      header: 'Created',
      render: (d) => <time dateTime={d.createdAt}>{formatDateTime(d.createdAt)}</time>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (d) =>
        d.status === 'pending' ? (
          <span className="muted">Next try {formatDateTime(d.nextAttemptAt)}</span>
        ) : (
          <button
            type="button"
            className="button"
            disabled={busyId === d.id}
            onClick={() => redeliver(d)}
            aria-label={`Redeliver ${d.id}`}
          >
            Redeliver
          </button>
        ),
    },
  ];

  let body;
  if (error && !rows) {
    body = <ErrorState message={`Could not load deliveries. ${error.message}`} onRetry={reload} />;
  } else if (rows && rows.length === 0) {
    body = <EmptyState message="Nothing sent yet. Deliveries appear here after the next matching change." />;
  } else {
    body = (
      <DataTable
        caption={`Deliveries to ${endpoint.url}`}
        columns={columns}
        rows={rows}
        loading={loading && !rows}
        sort={NO_SORT}
        onSort={() => {}}
        getRowKey={(d) => d.id}
      />
    );
  }

  return (
    <section className="card webhooks__deliveries" aria-label={`Deliveries to ${endpoint.url}`}>
      <div className="webhooks__deliveries-header">
        <h2 className="section-title">Latest deliveries</h2>
        <button type="button" className="button" onClick={reload}>
          Refresh
        </button>
      </div>
      {actionError && (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      )}
      {body}
    </section>
  );
}
