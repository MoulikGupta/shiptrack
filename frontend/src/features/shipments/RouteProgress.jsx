import { formatDateTime } from '../../utils/format';
import { routeProgressText } from './routeRules';

/**
 * Planned-route progress under the status stepper (A-16, mockup segmented bar): one bar per stop,
 * filled up to the stop reached last, then the progress line. "At risk" is written out, never colour only.
 * @param {{ route: object, delivered: boolean }} props route = shipment.route from the API
 */
export default function RouteProgress({ route, delivered }) {
  return (
    <div className="route-progress">
      <ol className="route-progress__bar" style={{ '--stop-count': route.stops.length }} aria-hidden="true">
        {route.stops.map((stop) => (
          <li
            key={stop.seq}
            className={`route-progress__stop${stop.reached ? ' route-progress__stop--done' : ''}`}
            title={stop.hub}
          />
        ))}
      </ol>
      <p className="route-progress__text">
        {routeProgressText(route, delivered)}
        {route.atRisk && <span className="route-progress__risk">At risk: predicted after the ETA</span>}
      </p>
    </div>
  );
}

/** Planned stops with planned and actual arrival (Details tab); the readable version of the bar. */
export function RouteStopsTable({ route }) {
  return (
    <table className="route-stops">
      <caption className="route-stops__caption">Planned route</caption>
      <thead>
        <tr>
          <th scope="col">Stop</th>
          <th scope="col">Planned</th>
          <th scope="col">Arrived</th>
        </tr>
      </thead>
      <tbody>
        {route.stops.map((stop) => (
          <tr key={stop.seq}>
            <th scope="row">
              {stop.seq}. {stop.hub}
            </th>
            <td>{formatDateTime(stop.plannedArrival)}</td>
            <td>
              {stop.actualArrival ? formatDateTime(stop.actualArrival) : stop.reached ? 'Passed (no event)' : '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
