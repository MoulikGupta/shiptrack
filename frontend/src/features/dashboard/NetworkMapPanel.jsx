import { useNavigate } from 'react-router-dom';
import { getDashboardMap } from '../../api/dashboard';
import { useLiveReload } from '../../live/LiveUpdatesContext';
import ErrorState from '../../components/ErrorState';
import IndiaMap from '../../components/IndiaMap';
import Skeleton from '../../components/Skeleton';
import { useApi } from '../../hooks/useApi';
import { useHubs } from '../../hubs/HubsContext';
import { getStatus } from '../../utils/status';
import { formatNumber } from '../../utils/format';

// With more shipments than this, routes would cover the whole map, so only pins are drawn (E-02).
const MAX_SHIPMENTS_WITH_LINES = 30;
const MAP_HEIGHT = 420;

/** One shipment as a map route: origin -> where it is now (solid) -> destination (dashed). */
function toRoute(shipment) {
  return {
    id: shipment.id,
    title: `${shipment.shipmentNo}, ${shipment.origin} to ${shipment.destination}, ${getStatus(shipment.status).label}`,
    status: shipment.status,
    stops: [shipment.origin, shipment.currentLocation, shipment.destination],
    reached: 1,
  };
}

/**
 * "Live network" panel on the dashboard (F-08 row 1, E-02). Loads separately from the summary,
 * so a map failure shows its own Retry without hiding the numbers.
 * @param {{ overlay?: import('react').ReactNode }} props
 *   overlay = the KPI counts; drawn over the map's empty corner (mockup), below the message otherwise.
 */
export default function NetworkMapPanel({ overlay }) {
  const { data, error, reload } = useApi(getDashboardMap);
  useLiveReload(reload); // A-10
  const { hubs, error: hubsError, reload: reloadHubs } = useHubs();
  const navigate = useNavigate();
  const shipments = data?.data;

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
    const showLines = shipments.length <= MAX_SHIPMENTS_WITH_LINES;
    mapShown = true;
    body = (
      <>
        <IndiaMap
          hubs={hubs}
          routes={shipments.map(toRoute)}
          showLines={showLines}
          label={`Map of India with ${formatNumber(shipments.length)} shipments on the move, each shown at its current hub. The same shipments are in the Shipments list.`}
          onPinClick={(route) => navigate(`/shipments/${route.id}`)}
        />
        <p className="muted panel-note">
          {shipments.length === 0
            ? 'No shipments on the move.'
            : `${formatNumber(shipments.length)} most recently updated shipments on the move${showLines ? '' : ' (routes hidden when more than 30)'}. Click a pin to open it.`}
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
