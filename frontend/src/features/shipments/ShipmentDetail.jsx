import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getShipment } from '../../api/shipments';
import { useAuth } from '../../auth/AuthContext';
import { canManageShipments, isAdmin } from '../../auth/roles';
import AddEventForm from './AddEventForm';
import CopyTrackingLinkButton from './CopyTrackingLinkButton';
import DocumentsTab from './DocumentsTab';
import EditShipmentForm from './EditShipmentForm';
import RoutePlanForm from './RoutePlanForm';
import RouteProgress, { RouteStopsTable } from './RouteProgress';
import { useApi } from '../../hooks/useApi';
import { useLiveReload } from '../../live/LiveUpdatesContext';
import StatusBadge from '../../components/StatusBadge';
import StatusStepper from '../../components/StatusStepper';
import Tabs from '../../components/Tabs';
import Timeline from '../../components/Timeline';
import Skeleton from '../../components/Skeleton';
import ErrorState from '../../components/ErrorState';
import IndiaMap from '../../components/IndiaMap';
import { useHubs } from '../../hubs/HubsContext';
import { hasModifier, isTypingTarget } from '../../utils/keyboard';
import { formatDate, formatDateTime, formatShortDate, formatWeight } from '../../utils/format';
import { PROGRESS_STEPS, getProgressStep, getStatus } from '../../utils/status';

const TABS = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'details', label: 'Details' },
  { id: 'documents', label: 'Documents' },
];

// 404 = no such shipment; 400 = id in the URL is not a valid number. Both mean "not found" to the user.
const NOT_FOUND_STATUSES = [400, 404];

/**
 * The shipment's path for the map (E-02): origin, then each new event location in time order, then the
 * destination if it has not been reached. `reached` is the index of where the shipment is now.
 * With a planned route (A-16) the map shows the plan instead, filled up to the stop reached last.
 */
export function routeForMap(shipment) {
  if (shipment.route) {
    const planned = shipment.route.stops.map((stop) => stop.hub);
    const reached = Math.max(shipment.route.currentStop, 0);
    return {
      id: shipment.id,
      title: `${shipment.shipmentNo}, planned route, at ${planned[reached]}, ${getStatus(shipment.status).label}`,
      status: shipment.status,
      stops: planned,
      reached,
    };
  }
  const stops = [shipment.origin];
  for (const event of [...shipment.events].reverse()) {
    if (stops.at(-1) !== event.location) stops.push(event.location);
  }
  const reached = stops.length - 1;
  if (stops.at(-1) !== shipment.destination) stops.push(shipment.destination);
  return {
    id: shipment.id,
    title: `${shipment.shipmentNo}, now at ${stops[reached]}, ${getStatus(shipment.status).label}`,
    status: shipment.status,
    stops,
    reached,
  };
}

function RouteMap({ shipment }) {
  const { hubs, error, reload } = useHubs();
  const route = routeForMap(shipment);
  const travelled = route.stops.slice(0, route.reached + 1).join(' → ');
  const remaining = route.stops.slice(route.reached + 1).join(' → ');
  const description = remaining ? `Travelled: ${travelled}. Still to go: ${remaining}.` : `Travelled: ${travelled}.`;

  if (error) return <ErrorState message={`Could not load the map. ${error.message}`} onRetry={reload} />;
  if (hubs.length === 0) return <Skeleton height={280} />;
  return (
    <div className="detail__route">
      {/* Screen readers get the path from the label; on screen the summary line and the timeline
          below give the same places, so the map is never the only way to read it. */}
      <IndiaMap
        hubs={hubs}
        routes={[route]}
        detailed
        label={`Route map of ${shipment.shipmentNo}. ${description} Solid line: travelled; dashed: still to go.`}
      />
    </div>
  );
}

/** The step a delayed shipment had reached: status of the newest event that is not "delayed". */
export function findDelayedAt(events) {
  return events.find((event) => event.status !== 'delayed')?.status;
}

/** "Step 2 of 4: In transit · ETA 21 Dec" (mockup line under the progress bars); also on /t/:code */
export function progressText(shipment, delayedAt) {
  const step = getProgressStep(shipment.status, delayedAt);
  const parts = [`Step ${step + 1} of ${PROGRESS_STEPS.length}: ${getStatus(PROGRESS_STEPS[step]).label}`];
  if (shipment.status !== 'delivered' && shipment.expectedDeliveryDate) {
    parts.push(`ETA ${formatShortDate(shipment.expectedDeliveryDate)}`);
  }
  return parts.join(' · ');
}

function DetailSkeleton() {
  return (
    <div aria-busy="true">
      <span className="visually-hidden">Loading shipment…</span>
      <Skeleton width="40%" height={24} />
      <p className="detail__summary">
        <Skeleton width="80%" />
      </p>
      <Skeleton height={40} />
    </div>
  );
}

function DetailsList({ shipment }) {
  const rows = [
    ['Origin', shipment.origin],
    ['Destination', shipment.destination],
    ['Consignee', shipment.consignee],
    ['Weight', formatWeight(shipment.weightKg)],
    ['Created by', shipment.createdBy?.name ?? '—'],
    [
      'Created on',
      <time key="created" dateTime={shipment.createdAt} title={shipment.createdAt}>
        {formatDateTime(shipment.createdAt)}
      </time>,
    ],
    ['ETA', shipment.expectedDeliveryDate ? formatDate(shipment.expectedDeliveryDate) : '—'],
    ['Tracking code', <code key="code">{shipment.trackingCode}</code>],
  ];
  return (
    <dl className="detail__list">
      {rows.map(([term, value]) => (
        <div key={term} className="detail__row">
          <dt className="muted">{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Detail panel for one shipment (IMPLEMENTATION.md F-05). Loads its own data, so a deep link
 * works without the list. Give it `key={id}` so the tab resets when another shipment opens.
 * @param {{ id: string, closeTo: string, onChanged?: () => void }} props
 *   closeTo = list URL (keeps the list filters); onChanged runs after an event is added (list refresh)
 */
export default function ShipmentDetail({ id, closeTo, onChanged }) {
  const fetchShipment = useCallback(() => getShipment(id), [id]);
  const { data, loading, error, reload } = useApi(fetchShipment);
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [planning, setPlanning] = useState(false); // A-16 route planner open
  const canManage = canManageShipments(user);
  const handleChanged = () => {
    reload();
    onChanged?.();
  };
  // A-10: someone else changed this shipment (the list reloads itself through ShipmentsPage).
  useLiveReload(reload, (event) => event.shipmentId === Number(id));
  const [activeTab, setActiveTab] = useState('timeline');
  const headingRef = useRef(null);
  const shipment = data?.data;
  const ready = Boolean(shipment) && !loading && !error;
  const delayedAt = shipment ? findDelayedAt(shipment.events) : undefined;

  // Move focus to the panel heading once it loads, so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (ready) headingRef.current?.focus();
  }, [ready]);

  // Escape closes the panel (E-10). An open modal handles Escape itself and stops it first;
  // inside a form field, or while the inline edit form is open, it is ignored so typing is not lost.
  const navigate = useNavigate();
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key !== 'Escape' || editing || planning || hasModifier(event) || isTypingTarget(event.target)) return;
      navigate(closeTo);
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [navigate, closeTo, editing, planning]);

  const closeLink = (
    <Link to={closeTo} className="button detail__close">
      Close
    </Link>
  );

  let body;
  if (error && NOT_FOUND_STATUSES.includes(error.status)) {
    body = (
      <div className="state">
        <h2 className="state__message">Shipment not found</h2>
        <Link to={closeTo}>Back to shipments</Link>
      </div>
    );
  } else if (error) {
    body = <ErrorState message={`Could not load this shipment. ${error.message}`} onRetry={reload} />;
  } else if (!ready) {
    body = <DetailSkeleton />;
  } else {
    body = (
      <>
        <div className="detail__header">
          <h2 className="detail__number" ref={headingRef} tabIndex={-1}>
            {shipment.shipmentNo}
          </h2>
          {closeLink}
        </div>
        <StatusBadge status={shipment.status} />
        {/* Route map at the top of the panel, as in the mockup (F-06 / E-02). */}
        <RouteMap shipment={shipment} />
        <p className="detail__summary">
          {shipment.origin} to {shipment.destination} for {shipment.consignee}, {formatWeight(shipment.weightKg)}
        </p>
        <StatusStepper status={shipment.status} delayedAt={delayedAt} />
        <p className="detail__progress">{progressText(shipment, delayedAt)}</p>
        {shipment.route && <RouteProgress route={shipment.route} delivered={shipment.status === 'delivered'} />}
        <Tabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} label="Shipment information">
          {activeTab === 'timeline' ? (
            <>
              {/* Viewers never see the form (F-05); the server also refuses them (403).
                  key: a fresh form after each new event, so the status choices match the new status. */}
              {canManage && <AddEventForm key={shipment.events.length} shipment={shipment} onAdded={handleChanged} />}
              <Timeline events={shipment.events} />
            </>
          ) : activeTab === 'documents' ? (
            <DocumentsTab shipmentId={shipment.id} canManage={canManage} delivered={shipment.status === 'delivered'} />
          ) : editing ? (
            <EditShipmentForm
              shipment={shipment}
              onCancel={(changedMeanwhile) => {
                setEditing(false);
                // Someone else saved while the form was open: show their version.
                if (changedMeanwhile) handleChanged();
              }}
              onSaved={() => {
                setEditing(false);
                handleChanged();
              }}
            />
          ) : planning ? (
            <RoutePlanForm
              shipment={shipment}
              onCancel={() => setPlanning(false)}
              onSaved={() => {
                setPlanning(false);
                handleChanged();
              }}
            />
          ) : (
            <>
              <DetailsList shipment={shipment} />
              {shipment.route && <RouteStopsTable route={shipment.route} />}
              <div className="detail__actions">
                {canManage && (
                  <button type="button" className="button" onClick={() => setEditing(true)}>
                    Edit
                  </button>
                )}
                {/* A-16: a delivered shipment's route is history (the API refuses changes too). */}
                {canManage && shipment.status !== 'delivered' && (
                  <button type="button" className="button" onClick={() => setPlanning(true)}>
                    {shipment.route ? 'Edit route' : 'Plan route'}
                  </button>
                )}
                {canManage && <CopyTrackingLinkButton shipment={shipment} />}
                {/* Admins can open this shipment's history in the activity log (A-02). */}
                {isAdmin(user) && (
                  <Link to={`/activity?entityType=shipment&entityId=${shipment.id}`}>Change history</Link>
                )}
              </div>
            </>
          )}
        </Tabs>
      </>
    );
  }

  return (
    <aside className="card detail" aria-label="Shipment details">
      {/* While loading or on error the header is not rendered, so Close stays reachable here. */}
      {!ready && <div className="detail__header detail__header--bare">{closeLink}</div>}
      {body}
    </aside>
  );
}
