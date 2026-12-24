import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getDashboardSummary } from '../../api/dashboard';
import { useAuth } from '../../auth/AuthContext';
import { canManageShipments } from '../../auth/roles';
import { useApi } from '../../hooks/useApi';
import { useLiveReload } from '../../live/LiveUpdatesContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useToast } from '../../toast/ToastContext';
import AreaChart from '../../components/AreaChart';
import ErrorState from '../../components/ErrorState';
import HorizontalBars from '../../components/HorizontalBars';
import Panel from '../../components/Panel';
import Skeleton from '../../components/Skeleton';
import StackedStatusBar from '../../components/StackedStatusBar';
import StatusBadge from '../../components/StatusBadge';
import NewShipmentModal from '../shipments/NewShipmentModal';
import NetworkMapPanel from './NetworkMapPanel';
import { STATUSES } from '../../utils/status';
import { formatDate, formatDateTime, formatNumber, formatRelativeTime } from '../../utils/format';

// KPI overlay on the map (F-08): the four counts the mockup shows; each opens the filtered list.
// Created and Out for delivery are in the "Shipments by status" chart below.
const KPIS = [
  { status: '', apiKey: 'total', label: 'Total' },
  { status: 'in_transit', apiKey: 'inTransit', label: 'In transit' },
  { status: 'delivered', apiKey: 'delivered', label: 'Delivered' },
  { status: 'delayed', apiKey: 'delayed', label: 'Delayed', alert: true },
];

// API totals use camelCase keys: in_transit -> inTransit.
function toApiKey(status) {
  return status.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());
}

const todayLabel = () =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(),
  );

/**
 * Shipments whose planned route predicts arrival after the ETA (A-16), under the delayed ones.
 * Hidden when there are none, so the panel looks as before for shipments without plans.
 */
function AtRiskList({ atRisk }) {
  if (atRisk.total === 0) return null;
  return (
    <div className="needs-attention__risk">
      <h3 className="panel__subtitle">
        At risk <Link to="/shipments?atRisk=true">View all {formatNumber(atRisk.total)}</Link>
      </h3>
      <ul className="panel-list">
        {atRisk.items.map((item) => (
          <li key={item.id}>
            <Link to={`/shipments/${item.id}`}>{item.shipmentNo}</Link> {item.origin} to {item.destination}
            <p className="panel-list__note panel-list__note--alert">
              Predicted {formatDateTime(item.predictedArrival)}, ETA {formatDate(item.expectedDeliveryDate)}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NeedsAttention({ items, total, atRisk }) {
  return (
    <Panel
      title="Needs attention"
      action={total > 0 && <Link to="/shipments?status=delayed">View all {formatNumber(total)}</Link>}
    >
      {items.length === 0 ? (
        <p className="muted">Nothing is delayed right now.</p>
      ) : (
        <ul className="panel-list">
          {items.map((item) => (
            <li key={item.id}>
              <Link to={`/shipments/${item.id}`}>{item.shipmentNo}</Link> {item.origin} to {item.destination}
              {item.remarks && <p className="panel-list__note panel-list__note--alert">{item.remarks}</p>}
            </li>
          ))}
        </ul>
      )}
      <AtRiskList atRisk={atRisk} />
    </Panel>
  );
}

function RecentActivity({ events }) {
  return (
    <Panel title="Recent activity">
      {events.length === 0 ? (
        <p className="muted">No activity yet.</p>
      ) : (
        <ul className="panel-list">
          {events.map((event) => (
            <li key={event.eventId}>
              {/* One sentence per event, as in the mockup: "Asha marked SHP-1005 Delivered at Mumbai". */}
              {event.userName} {event.status === 'created' ? 'created' : 'marked'}{' '}
              <Link to={`/shipments/${event.shipmentId}`}>{event.shipmentNo}</Link>{' '}
              {event.status !== 'created' && <StatusBadge status={event.status} />} at {event.location}
              <p className="panel-list__note muted">
                <time dateTime={event.eventTime} title={formatDateTime(event.eventTime)}>
                  {formatRelativeTime(event.eventTime)}
                </time>
              </p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true">
      <span className="visually-hidden">Loading the overview…</span>
      <Skeleton height={80} />
    </div>
  );
}

/**
 * Network overview (IMPLEMENTATION.md F-08). The numbers come from one summary request (a failure shows
 * one error state); the map loads separately and stays usable if the summary fails.
 */
export default function DashboardPage() {
  usePageTitle('Dashboard');
  const { data, error, reload } = useApi(getDashboardSummary);
  useLiveReload(reload); // A-10: counts follow other people's changes
  const { user } = useAuth();
  const showToast = useToast();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const summary = data?.data;

  const handleCreated = (shipment) => {
    setCreating(false);
    showToast(`Shipment ${shipment.shipmentNo} created`);
    navigate(`/shipments/${shipment.id}`);
  };

  // Error and loading states sit above the map; the counts themselves overlay it.
  let status = null;
  let kpis = null;
  if (error) {
    status = <ErrorState message={`Could not load the overview. ${error.message}`} onRetry={reload} />;
  } else if (!summary) {
    status = <DashboardSkeleton />;
  } else {
    kpis = (
      <ul className="kpi-overlay">
        {KPIS.map(({ status: key, apiKey, label, alert }) => (
          <li key={apiKey}>
            <Link to={key ? `/shipments?status=${key}` : '/shipments'} className="kpi-overlay__item">
              <span className="kpi-overlay__label">{label}</span>
              <span className={alert ? 'kpi-overlay__value kpi-overlay__value--alert' : 'kpi-overlay__value'}>
                {formatNumber(summary.totals[apiKey])}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  let charts = null;
  let sidePanels = null;
  if (summary) {
    const { totals, deliveriesPerDay, needsAttention, atRisk, recentActivity, hubLoad } = summary;
    const statusCounts = Object.fromEntries(STATUSES.map((s) => [s.key, totals[toApiKey(s.key)]]));
    const hasDeliveries = deliveriesPerDay.some((day) => day.count > 0);
    sidePanels = (
      <div className="dashboard-side">
        <NeedsAttention items={needsAttention} total={totals.delayed} atRisk={atRisk} />
        <RecentActivity events={recentActivity} />
      </div>
    );
    charts = (
      <div className="dashboard-grid dashboard-grid--3">
        <Panel title="Deliveries, last 14 days">
          {hasDeliveries ? (
            <AreaChart
              data={deliveriesPerDay}
              title="Deliveries, last 14 days"
              unit="deliveries"
              colorVar="--status-delivered"
            />
          ) : (
            <p className="muted">No deliveries yet.</p>
          )}
        </Panel>
        <Panel title="Shipments by status">
          <StackedStatusBar counts={statusCounts} />
        </Panel>
        <Panel title="Active shipments by hub">
          {hubLoad.length === 0 ? (
            <p className="muted">No shipments on the move.</p>
          ) : (
            <HorizontalBars
              rows={hubLoad.map((row) => ({ label: row.hub, value: row.activeShipments }))}
              colorVar="--status-in-transit"
              unit="active shipments"
            />
          )}
        </Panel>
      </div>
    );
  }

  return (
    <section>
      <div className="page__header">
        <div>
          <h1 className="page__title">Network overview</h1>
          <p className="page__subtitle">{todayLabel()}</p>
        </div>
        {canManageShipments(user) && (
          <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
            New shipment
          </button>
        )}
      </div>
      {creating && <NewShipmentModal onClose={() => setCreating(false)} onCreated={handleCreated} />}
      {status}
      {/* Row 1: map with the counts + attention/activity; row 2: the three charts (F-08 layout). */}
      <div className="dashboard-top">
        <NetworkMapPanel overlay={kpis} />
        {sidePanels}
      </div>
      {charts}
    </section>
  );
}
