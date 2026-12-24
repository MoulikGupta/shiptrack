import { STATUSES } from '../../utils/status';
import { formatNumber } from '../../utils/format';

/**
 * Status chips above the dashboard map (E-02 extension): each one shows or hides that status's pins.
 * Only statuses that are on the map get a chip; the count says how many pins it covers.
 * @param {{ shipments: { status: string }[], hidden: Set<string>, onToggle: (status: string) => void }} props
 */
export default function MapFilters({ shipments, hidden, onToggle }) {
  const counts = new Map();
  for (const shipment of shipments) counts.set(shipment.status, (counts.get(shipment.status) ?? 0) + 1);
  const shown = STATUSES.filter((status) => counts.has(status.key));
  if (shown.length < 2) return null; // one status: nothing to filter

  return (
    <div className="map-filters" role="group" aria-label="Show on the map">
      {shown.map((status) => (
        <button
          key={status.key}
          type="button"
          className="map-filters__chip"
          aria-pressed={!hidden.has(status.key)}
          onClick={() => onToggle(status.key)}
        >
          <span className="map-filters__swatch" style={{ background: `var(${status.colorVar})` }} aria-hidden="true" />
          {status.label} {formatNumber(counts.get(status.key))}
        </button>
      ))}
    </div>
  );
}
