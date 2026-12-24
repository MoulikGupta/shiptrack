import { useCallback, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { getPublicTracking } from '../api/tracking';
import BrandMark from '../components/BrandMark';
import ErrorState from '../components/ErrorState';
import IndiaMap from '../components/IndiaMap';
import Skeleton from '../components/Skeleton';
import StatusBadge from '../components/StatusBadge';
import StatusStepper from '../components/StatusStepper';
import Timeline from '../components/Timeline';
import { findDelayedAt, progressText, routeForMap } from '../features/shipments/ShipmentDetail';
import { useApi } from '../hooks/useApi';
import { usePageTitle } from '../hooks/usePageTitle';

// Asks search engines not to list tracking pages (the API also sends X-Robots-Tag: noindex).
function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.append(meta);
    return () => meta.remove();
  }, []);
}

function TrackingDetails({ shipment }) {
  // The public view has no ids; the shipment number and the list position are enough as keys.
  const events = shipment.events.map((event, index) => ({ ...event, id: index, remarks: null }));
  const delayedAt = findDelayedAt(events);
  const route = routeForMap({ ...shipment, id: shipment.shipmentNo, events });
  return (
    <>
      <div className="tracking__heading">
        <h1 className="tracking__number">{shipment.shipmentNo}</h1>
        <StatusBadge status={shipment.status} />
      </div>
      <p className="detail__summary">
        {shipment.origin} to {shipment.destination}
      </p>
      <StatusStepper status={shipment.status} delayedAt={delayedAt} />
      <p className="detail__progress">{progressText(shipment, delayedAt)}</p>
      {/* A-12: only that it exists; who signed and the files stay private. */}
      {shipment.proofOfDelivery && <p className="tracking__pod">Proof of delivery recorded</p>}
      {shipment.places.length > 0 && (
        <div className="detail__route">
          <IndiaMap
            hubs={shipment.places}
            routes={[route]}
            detailed
            label={`Route map of ${shipment.shipmentNo}: ${route.stops.join(' → ')}. Solid line: travelled; dashed: still to go.`}
          />
        </div>
      )}
      <h2 className="tracking__section">Tracking history</h2>
      <Timeline events={events} />
    </>
  );
}

/**
 * Public tracking page /t/:code (ADVANCED_TRACK A-05): no sign-in, no navigation.
 * Shows only what the API makes public: status, route and the timeline without remarks.
 */
export default function TrackingPage() {
  usePageTitle('Track shipment');
  useNoIndex();
  const { code } = useParams();
  const fetchTracking = useCallback(() => getPublicTracking(code), [code]);
  const { data, loading, error, reload } = useApi(fetchTracking);
  const shipment = data?.data;

  let body;
  if (error?.status === 404) {
    body = (
      <div className="state">
        <h1 className="state__message">We could not find this shipment</h1>
        <p className="muted">Check the tracking code in your link or message and try again.</p>
      </div>
    );
  } else if (error?.status === 429) {
    body = (
      <ErrorState message="Too many lookups from your network. Please wait a minute and try again." onRetry={reload} />
    );
  } else if (error) {
    body = <ErrorState message={`Could not load the tracking details. ${error.message}`} onRetry={reload} />;
  } else if (loading || !shipment) {
    body = (
      <div aria-busy="true">
        <span className="visually-hidden">Loading tracking details…</span>
        <Skeleton width="40%" height={28} />
        <Skeleton height={40} />
        <Skeleton height={200} />
      </div>
    );
  } else {
    body = <TrackingDetails shipment={shipment} />;
  }

  return (
    <div className="tracking">
      <header className="tracking__brand">
        <BrandMark />
        <span className="tracking__brand-name">ShipTrack</span>
        <span className="muted">Shipment tracking</span>
      </header>
      <main className="card tracking__card">{body}</main>
      <p className="tracking__note muted">This page shows delivery progress only. Times are in your local time.</p>
    </div>
  );
}
