import { useState } from 'react';
import { listWebhooks, updateWebhook } from '../../api/webhooks';
import DataTable from '../../components/DataTable';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { useApi } from '../../hooks/useApi';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useToast } from '../../toast/ToastContext';
import CreateWebhookModal from './CreateWebhookModal';
import DeleteWebhookDialog from './DeleteWebhookDialog';
import DeliveriesPanel from './DeliveriesPanel';

const NO_SORT = { by: '', dir: 'asc' };

/**
 * Webhooks page (ADVANCED_TRACK A-14), admin only: endpoints that receive shipment changes, and what
 * was sent to them.
 */
export default function WebhooksPage() {
  usePageTitle('Webhooks');
  const { data, loading, error, reload } = useApi(listWebhooks);
  const showToast = useToast();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');
  const endpoints = data?.data ?? null;
  const selected = endpoints?.find((endpoint) => endpoint.id === selectedId) ?? null;

  async function toggle(endpoint) {
    setBusyId(endpoint.id);
    setActionError('');
    try {
      await updateWebhook(endpoint.id, { isActive: !endpoint.isActive });
      showToast(`Endpoint turned ${endpoint.isActive ? 'off' : 'on'}`);
      reload();
    } catch (failure) {
      setActionError(`Could not change ${endpoint.url}: ${failure.message}`);
    } finally {
      setBusyId(null);
    }
  }

  const columns = [
    { key: 'url', header: 'URL', render: (w) => <code className="webhooks__url">{w.url}</code> },
    { key: 'events', header: 'Events', render: (w) => w.events.join(', ') },
    { key: 'status', header: 'Status', render: (w) => (w.isActive ? 'On' : <span className="muted">Off</span>) },
    {
      key: 'queue',
      header: 'Queued / failed',
      render: (w) => (
        <span className={w.failedCount > 0 ? 'webhooks__failed' : undefined}>
          {w.pendingCount} / {w.failedCount}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (w) => (
        <div className="users__actions">
          <button
            type="button"
            className="button"
            aria-pressed={selectedId === w.id}
            onClick={() => setSelectedId(selectedId === w.id ? null : w.id)}
            aria-label={`Deliveries to ${w.url}`}
          >
            Deliveries
          </button>
          <button
            type="button"
            className="button"
            disabled={busyId === w.id}
            onClick={() => toggle(w)}
            aria-label={`Turn ${w.isActive ? 'off' : 'on'} ${w.url}`}
          >
            {w.isActive ? 'Turn off' : 'Turn on'}
          </button>
          <button type="button" className="button" onClick={() => setDeleting(w)} aria-label={`Delete ${w.url}`}>
            Delete
          </button>
        </div>
      ),
    },
  ];

  let body;
  if (error && !endpoints) {
    body = <ErrorState message={`Could not load webhooks. ${error.message}`} onRetry={reload} />;
  } else if (endpoints && endpoints.length === 0) {
    body = <EmptyState message="No webhook endpoints yet. Add one to send shipment changes to a partner system." />;
  } else {
    body = (
      <DataTable
        caption="Webhook endpoints"
        columns={columns}
        rows={endpoints}
        loading={loading && !endpoints}
        sort={NO_SORT}
        onSort={() => {}}
        getRowKey={(w) => w.id}
      />
    );
  }

  return (
    <section>
      <div className="page__header">
        <div>
          <h1 className="page__title">Webhooks</h1>
          <p className="page__subtitle">Partner systems told about shipment changes, signed and retried.</p>
        </div>
        <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
          Add endpoint
        </button>
      </div>
      {actionError && (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      )}
      {creating && <CreateWebhookModal onClose={() => setCreating(false)} onCreated={reload} />}
      {deleting && (
        <DeleteWebhookDialog
          endpoint={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            showToast('Endpoint deleted');
            if (selectedId === deleting.id) setSelectedId(null);
            setDeleting(null);
            reload();
          }}
        />
      )}
      <div className="card">{body}</div>
      {selected && <DeliveriesPanel key={selected.id} endpoint={selected} />}
    </section>
  );
}
