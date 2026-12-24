import { useState } from 'react';
import { listApiKeys } from '../../api/apiKeys';
import DataTable from '../../components/DataTable';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { useApi } from '../../hooks/useApi';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useToast } from '../../toast/ToastContext';
import { formatDateTime } from '../../utils/format';
import CreateApiKeyModal from './CreateApiKeyModal';
import RevokeApiKeyDialog from './RevokeApiKeyDialog';
import { maskedKey, scopeLabel } from './apiKeyRules';

const NO_SORT = { by: '', dir: 'asc' }; // the API returns newest first

/**
 * API keys page (ADVANCED_TRACK A-15), admin only (the route is wrapped in RequireRole).
 * Partners' systems use these keys on /api/partner; this page creates and revokes them.
 */
export default function ApiKeysPage() {
  usePageTitle('API keys');
  const { data, loading, error, reload } = useApi(listApiKeys);
  const showToast = useToast();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState(null);
  const keys = data?.data ?? null;

  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (k) => (
        <>
          <span className="users__name">{k.name}</span>
          <br />
          <code className="muted">{maskedKey(k.prefix)}</code>
        </>
      ),
    },
    { key: 'scopes', header: 'Permissions', render: (k) => k.scopes.map(scopeLabel).join(', ') },
    { key: 'createdBy', header: 'Created by', render: (k) => k.createdBy.name },
    {
      key: 'lastUsed',
      header: 'Last used',
      render: (k) =>
        k.lastUsedAt ? (
          <time dateTime={k.lastUsedAt}>{formatDateTime(k.lastUsedAt)}</time>
        ) : (
          <span className="muted">Never</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (k) => (k.revokedAt ? <span className="muted">Revoked {formatDateTime(k.revokedAt)}</span> : 'Active'),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (k) =>
        k.revokedAt ? null : (
          <button type="button" className="button" onClick={() => setRevoking(k)} aria-label={`Revoke ${k.name}`}>
            Revoke
          </button>
        ),
    },
  ];

  let body;
  if (error && !keys) {
    body = <ErrorState message={`Could not load API keys. ${error.message}`} onRetry={reload} />;
  } else if (keys && keys.length === 0) {
    body = <EmptyState message="No API keys yet. Create one for each partner system that needs access." />;
  } else {
    body = (
      <DataTable
        caption="API keys"
        columns={columns}
        rows={keys}
        loading={loading && !keys}
        sort={NO_SORT}
        onSort={() => {}}
        getRowKey={(k) => k.id}
      />
    );
  }

  return (
    <section>
      <div className="page__header">
        <div>
          <h1 className="page__title">API keys</h1>
          <p className="page__subtitle">Keys for partner systems, such as a carrier posting tracking events.</p>
        </div>
        <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
          New API key
        </button>
      </div>
      {creating && <CreateApiKeyModal onClose={() => setCreating(false)} onCreated={reload} />}
      {revoking && (
        <RevokeApiKeyDialog
          apiKey={revoking}
          onClose={() => setRevoking(null)}
          onRevoked={() => {
            showToast(`${revoking.name} revoked`);
            setRevoking(null);
            reload();
          }}
        />
      )}
      <div className="card">{body}</div>
    </section>
  );
}
