import { useState } from 'react';
import { listUsers, updateUser } from '../../api/users';
import { useAuth } from '../../auth/AuthContext';
import { ROLES, ROLE_LABELS } from '../../auth/roles';
import DataTable from '../../components/DataTable';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { useApi } from '../../hooks/useApi';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useToast } from '../../toast/ToastContext';
import { formatDateTime } from '../../utils/format';
import CreateUserModal from './CreateUserModal';

// The table is not sortable: the API already returns admins first, then by name.
const NO_SORT = { by: '', dir: 'asc' };

/**
 * Users page (F-02), admin only (the route is wrapped in RequireRole).
 * Row actions change the role or (de)activate; your own row has none, because the API forbids it.
 */
export default function UsersPage() {
  usePageTitle('Users');
  const { data, loading, error, reload } = useApi(listUsers);
  const { user: me } = useAuth();
  const showToast = useToast();
  const [creating, setCreating] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [actionError, setActionError] = useState('');
  const users = data?.data ?? null;

  async function change(user, changes, doneMessage) {
    setSavingId(user.id);
    setActionError('');
    try {
      await updateUser(user.id, changes);
      showToast(doneMessage);
      reload();
    } catch (failure) {
      setActionError(`Could not update ${user.name}: ${failure.message}`);
    } finally {
      setSavingId(null);
    }
  }

  const handleCreated = (user) => {
    setCreating(false);
    showToast(`User ${user.name} created`);
    reload();
  };

  const columns = [
    { key: 'name', header: 'Name', render: (u) => <span className="users__name">{u.name}</span> },
    { key: 'email', header: 'Email', render: (u) => u.email },
    {
      key: 'role',
      header: 'Role',
      render: (u) => <span className={`role-badge role-badge--${u.role}`}>{ROLE_LABELS[u.role]}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (u) => (u.isActive ? 'Active' : <span className="muted">Deactivated</span>),
    },
    {
      key: 'lastLogin',
      header: 'Last sign-in',
      render: (u) =>
        u.lastLoginAt ? (
          <time dateTime={u.lastLoginAt}>{formatDateTime(u.lastLoginAt)}</time>
        ) : (
          <span className="muted">Never</span>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (u) => {
        if (u.id === me?.id) return <span className="muted">This is you</span>;
        const busy = savingId === u.id;
        return (
          <div className="users__actions" aria-busy={busy || undefined}>
            <select
              aria-label={`Role for ${u.name}`}
              value={u.role}
              disabled={busy}
              onChange={(event) =>
                change(u, { role: event.target.value }, `${u.name} is now ${ROLE_LABELS[event.target.value]}`)
              }
            >
              {Object.values(ROLES).map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="button"
              disabled={busy}
              aria-label={`${u.isActive ? 'Deactivate' : 'Reactivate'} ${u.name}`}
              onClick={() =>
                change(u, { isActive: !u.isActive }, `${u.name} ${u.isActive ? 'deactivated' : 'reactivated'}`)
              }
            >
              {u.isActive ? 'Deactivate' : 'Reactivate'}
            </button>
          </div>
        );
      },
    },
  ];

  let body;
  if (error && !users) {
    body = <ErrorState message={`Could not load users. ${error.message}`} onRetry={reload} />;
  } else if (users && users.length === 0) {
    body = <EmptyState message="No users yet." />;
  } else {
    body = (
      <DataTable
        caption="Users"
        columns={columns}
        rows={users}
        loading={loading && !users}
        sort={NO_SORT}
        onSort={() => {}}
        getRowKey={(u) => u.id}
      />
    );
  }

  return (
    <section>
      <div className="page__header">
        <div>
          <h1 className="page__title">Users</h1>
          <p className="page__subtitle">Who can sign in, and what they can do.</p>
        </div>
        <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
          Create user
        </button>
      </div>
      {actionError && (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      )}
      {creating && <CreateUserModal onClose={() => setCreating(false)} onCreated={handleCreated} />}
      <div className="card">{body}</div>
    </section>
  );
}
