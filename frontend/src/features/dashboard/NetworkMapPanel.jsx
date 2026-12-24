import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getDashboardMap, getHubActivity } from '../../api/dashboard';
import { useLiveReload } from '../../live/LiveUpdatesContext';
import ErrorState from '../../components/ErrorState';
import IndiaMap from '../../components/IndiaMap';
import Skeleton from '../../components/Skeleton';
import { useApi } from '../../hooks/useApi';
import { useHubs } from '../../hubs/HubsContext';
import { getStatus } from '../../utils/status';
import { formatNumber, formatShortDate } from '../../utils/format';
import MapFilters from './MapFilters';

// With more shipments than this, routes would cover the whole map, so only pins are drawn (E-02).
const MAX_SHIPMENTS_WITH_LINES = 30;
const MAP_HEIGHT = 420;

/** Lines of the card shown when a pin is hovered or selected with the keyboard. */
function cardLines(shipment) {
  const eta = shipment.expectedDeliveryDate ? `ETA ${formatShortDate(shipment.expectedDeliveryDate)}` : 'No ETA';
  const lines = [
    shipment.shipmentNo,
    `${shipment.origin} to ${shipment.destination}`,
    `${getStatus(shipment.status).label} at ${shipment.currentLocation} · ${eta}`,
  ];
  if (shipment.atRisk) lines.push('At risk: predicted after the ETA');
  return lines;
}

/** One shipment as a map route: origin -> where it is now (solid) -> destination (dashed). */
function toRoute(shipment) {
  return {
    id: shipment.id,
    title: `${shipment.shipmentNo}, ${shipment.origin} to ${shipment.destination}, ${getStatus(shipment.status).label}${shipment.atRisk ? ', at risk' : ''}`,
    details: cardLines(shipment),
    status: shipment.status,
    atRisk: shipment.atRisk,
    stops: [shipment.origin, shipment.currentLocation, shipment.destination],
    reached: 1,
  };
}

/** The sentence under the map: what is shown, what is hidden, how to use it. */
function mapNote({ total, shown, showLines, atRiskCount }) {
  if (total === 0) return 'No shipments on the move.';
  const parts = [`${formatNumber(total)} most recently updated shipments on the move`];
  if (shown < total) parts[0] += ` (${formatNumber(shown)} shown)`;
  if (!showLines) parts[0] += ' (routes hidden when more than 30)';
  let note = `${parts[0]}.`;
  if (atRiskCount > 0) note += ` ${formatNumber(atRiskCount)} at risk (red ring).`;
  return `${note} Click a pin to open it.`;
}

/**
 * "Live network" panel on the dashboard (F-08 row 1, E-02). Loads separately from the summary,
 * so a map failure shows its own Retry without hiding the numbers. Hub heat is optional: if it
 * cannot be loaded the map is shown without it.
 * @param {{ overlay?: import('react').ReactNode }} props
 *   overlay = the KPI counts; drawn over the map's empty corner (mockup), below the message otherwise.
 */
export default function NetworkMapPanel({ overlay }) {
  const { data, error, reload } = useApi(getDashboardMap);
  const activity = useApi(getHubActivity);
  useLiveReload(reload); // A-10
  useLiveReload(activity.reload);
  const { hubs, error: hubsError, reload: reloadHubs } = useHubs();
  const navigate = useNavigate();
  const [hiddenStatuses, setHiddenStatuses] = useState(() => new Set());
  const shipments = data?.data;

  const toggleStatus = (status) =>
    setHiddenStatuses((current) => {
      const next = new Set(current);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });

  let body;
  let mapShown = false;
  if (error || hubsError) {
    const retry = () => {
      if (error) reload();
      if (hubsError) reloadHubs();
    };
    body = <ErrorState message={`Could not load the map. ${(error ?? hubsError).message}`} onRetry={retry} />;
  } else if (!shipments || hubs.length === 0) {
    body = <Skeleton height={MAP_HEIGHT} />;
  } else {
    const visible = shipments.filter((shipment) => !hiddenStatuses.has(shipment.status));
    const showLines = visible.length <= MAX_SHIPMENTS_WITH_LINES;
    const atRiskCount = visible.filter((shipment) => shipment.atRisk).length;
    mapShown = true;
    body = (
      <>
        <MapFilters shipments={shipments} hidden={hiddenStatuses} onToggle={toggleStatus} />
        <IndiaMap
          hubs={hubs}
          routes={visible.map(toRoute)}
          hubActivity={activity.data?.data ?? []}
          showLines={showLines}
          interactive
          label={`Map of India with ${formatNumber(visible.length)} shipments on the move, each shown at its current hub. The same shipments are in the Shipments list.`}
          onPinClick={(route) => navigate(`/shipments/${route.id}`)}
        />
        <p className="muted panel-note">
          {mapNote({ total: shipments.length, shown: visible.length, showLines, atRiskCount })}
        </p>
      </>
    );
  }

  return (
    <section className="card panel network-map">
      <div className="panel__header">
        <h2 className="panel__title">Live network</h2>
        <span className="muted">Current position</span>
      </div>
      <div className={mapShown ? 'network-map__stage network-map__stage--map' : 'network-map__stage'}>
        {body}
        {overlay}
      </div>
    </section>
  );
}
