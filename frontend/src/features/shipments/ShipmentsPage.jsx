import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { listShipments } from '../../api/shipments';
import { useAuth } from '../../auth/AuthContext';
import { canManageShipments, isAdmin } from '../../auth/roles';
import { useToast } from '../../toast/ToastContext';
import NewShipmentModal from './NewShipmentModal';
import ExportCsvButton from './ExportCsvButton';
import { useApi } from '../../hooks/useApi';
import { useLiveReload } from '../../live/LiveUpdatesContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import DataTable from '../../components/DataTable';
import Pagination from '../../components/Pagination';
import StatusBadge from '../../components/StatusBadge';
import StatusStepper from '../../components/StatusStepper';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import FilterBar from './FilterBar';
import ShipmentDetail from './ShipmentDetail';
import { PAGE_SIZE, useShipmentFilters } from './useShipmentFilters';
import { rangeToDates } from '../../utils/dateRange';
import { formatShortDate, formatWeight } from '../../utils/format';

// Shortcut buttons that set filters (mockup tabs: All / Delayed / Created today; At risk from A-16).
const SHORTCUTS = [
  { id: 'all', label: 'All', filters: { status: '', range: '', q: '', atRisk: false } },
  { id: 'delayed', label: 'Delayed', filters: { status: 'delayed', range: '', q: '', atRisk: false } },
  { id: 'today', label: 'Created today', filters: { status: '', range: 'today', q: '', atRisk: false } },
  { id: 'atRisk', label: 'At risk', filters: { status: '', range: '', q: '', atRisk: true } },
];

function activeShortcut(filters) {
  return SHORTCUTS.find((s) => Object.entries(s.filters).every(([key, value]) => filters[key] === value))?.id;
}

// The API only takes atRisk=true; without the filter the parameter is left out.
const atRiskQuery = (atRisk) => (atRisk ? { atRisk: 'true' } : {});

// Today as YYYY-MM-DD in the browser's timezone ('en-CA' formats dates that way).
const todayString = () => new Date().toLocaleDateString('en-CA');

/** ETA cell (E-07): "Done" when delivered; a past date is marked "overdue" in words, not only colour. */
export function EtaCell({ shipment, today = todayString() }) {
  if (shipment.status === 'delivered') return 'Done';
  if (!shipment.expectedDeliveryDate) return '—';
  const date = formatShortDate(shipment.expectedDeliveryDate);
  if (shipment.expectedDeliveryDate < today) {
    return <span className="eta--overdue">{date} (overdue)</span>;
  }
  return date;
}

export default function ShipmentsPage() {
  usePageTitle('Shipments');
  const { id: selectedId } = useParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const { filters, updateFilters, clearFilters, hasFilters } = useShipmentFilters();

  const { q, status, range, atRisk, page, sortBy, sortDir } = filters;
  const fetchList = useCallback(
    () =>
      listShipments({
        q,
        status,
        ...rangeToDates(range),
        ...atRiskQuery(atRisk),
        page,
        pageSize: PAGE_SIZE,
        sortBy,
        sortDir,
      }),
    [q, status, range, atRisk, page, sortBy, sortDir],
  );
  const list = useApi(fetchList);
  // Overall total for "N of TOTAL shipments"; one row is enough to read meta.total.
  const fetchTotal = useCallback(() => listShipments({ pageSize: 1 }), []);
  const overall = useApi(fetchTotal);

  const openShipment = (shipment) => navigate(`/shipments/${shipment.id}${search}`);

  const { user } = useAuth();
  const showToast = useToast();
  const [creating, setCreating] = useState(false);
  const refreshList = () => {
    list.reload();
    overall.reload();
  };
  useLiveReload(refreshList); // A-10: rows and counts follow other people's changes
  // F-04: close, toast, refresh the list and open the new shipment in the panel.
  const handleCreated = (shipment) => {
    setCreating(false);
    showToast(`Shipment ${shipment.shipmentNo} created`);
    refreshList();
    openShipment(shipment);
  };

  // When the detail panel closes, put keyboard focus back on that shipment's link in the list,
  // so keyboard users continue where they were instead of at the top of the page (§7.8).
  const listRef = useRef(null);
  const lastOpenedId = useRef(selectedId);
  useEffect(() => {
    if (selectedId) {
      lastOpenedId.current = selectedId;
    } else if (lastOpenedId.current) {
      listRef.current?.querySelector(`[data-shipment-id="${lastOpenedId.current}"]`)?.focus();
      lastOpenedId.current = undefined;
    }
  }, [selectedId]);

  // Same column: flip direction. New column: start ascending.
  const handleSort = (key) =>
    updateFilters({ sortBy: key, sortDir: key === sortBy && sortDir === 'asc' ? 'desc' : 'asc' });

  const columns = [
    {
      key: 'shipmentNo',
      header: 'Shipment',
      sortKey: 'shipmentNo',
      render: (s) => (
        <Link
          to={`/shipments/${s.id}${search}`}
          className="data-table__link"
          data-shipment-id={s.id}
          onClick={(e) => e.stopPropagation()}
        >
          {s.shipmentNo}
        </Link>
      ),
    },
    {
      key: 'route',
      header: 'Route',
      sortKey: 'origin',
      render: (s) => (
        <>
          {s.origin} to {s.destination}
          <StatusStepper status={s.status} compact />
        </>
      ),
    },
    {
      key: 'consignee',
      header: 'Consignee',
      sortKey: 'consignee',
      className: 'hide-narrow',
      render: (s) => (
        <span className="truncate" title={s.consignee}>
          {s.consignee}
        </span>
      ),
    },
    {
      key: 'weight',
      header: 'Weight',
      sortKey: 'weightKg',
      className: 'hide-narrow',
      render: (s) => formatWeight(s.weightKg),
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      render: (s) => (
        <>
          <StatusBadge status={s.status} />
          {s.atRisk && (
            <span className="risk-tag" title="Planned route predicts arrival after the ETA">
              At risk
            </span>
          )}
        </>
      ),
    },
    { key: 'eta', header: 'ETA', sortKey: 'expectedDeliveryDate', render: (s) => <EtaCell shipment={s} /> },
  ];

  const current = activeShortcut(filters);
  const meta = list.data?.meta;
  const rows = list.data?.data ?? [];
  const isEmpty = !list.loading && !list.error && rows.length === 0;

  return (
    <section>
      <div className="page__header">
        <div>
          <h1 className="page__title">Shipments</h1>
          <p className="page__subtitle">Select a shipment to see its timeline and details</p>
        </div>
        <div className="page__actions">
          {/* The export uses the filters and sort on screen, but every page (E-05). */}
          {isAdmin(user) && (
            <ExportCsvButton query={{ q, status, ...rangeToDates(range), ...atRiskQuery(atRisk), sortBy, sortDir }} />
          )}
          {canManageShipments(user) && (
            <Link to="/shipments/import" className="button">
              Import CSV
            </Link>
          )}
          {canManageShipments(user) && (
            <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
              New shipment
            </button>
          )}
        </div>
      </div>
      {creating && <NewShipmentModal onClose={() => setCreating(false)} onCreated={handleCreated} />}

      <div className={selectedId ? 'shipments-layout shipments-layout--with-detail' : 'shipments-layout'}>
        <div className="card card--flush shipments-list" ref={listRef}>
          <div className="tabs__list" role="group" aria-label="Quick filters">
            {SHORTCUTS.map((shortcut) => (
              <button
                key={shortcut.id}
                type="button"
                className="tabs__tab"
                aria-pressed={current === shortcut.id}
                onClick={() => updateFilters(shortcut.filters)}
              >
                {shortcut.label}
              </button>
            ))}
          </div>

          <div className="list-toolbar">
            <FilterBar filters={filters} onChange={updateFilters} />
            {meta && overall.data && (
              <p className="list-toolbar__count muted" aria-live="polite">
                {meta.total} of {overall.data.meta.total} shipments
              </p>
            )}
          </div>

          <div aria-busy={list.loading}>
            {list.error ? (
              <ErrorState message={`Could not load shipments. ${list.error.message}`} onRetry={list.reload} />
            ) : isEmpty ? (
              <EmptyState
                message={hasFilters ? 'No shipments match these filters.' : 'No shipments yet.'}
                action={
                  hasFilters && (
                    <button type="button" className="button" onClick={clearFilters}>
                      Clear filters
                    </button>
                  )
                }
              />
            ) : (
              <DataTable
                caption="Shipments"
                columns={columns}
                rows={rows}
                loading={list.loading && !list.data}
                sort={{ by: sortBy, dir: sortDir }}
                onSort={handleSort}
                getRowKey={(s) => s.id}
                isRowSelected={(s) => String(s.id) === selectedId}
                onRowClick={openShipment}
              />
            )}
          </div>

          {meta && !list.error && (
            <Pagination
              page={page}
              totalPages={meta.totalPages}
              onPageChange={(next) => updateFilters({ page: next })}
            />
          )}
        </div>

        {selectedId && (
          <ShipmentDetail key={selectedId} id={selectedId} closeTo={`/shipments${search}`} onChanged={refreshList} />
        )}
      </div>
    </section>
  );
}
