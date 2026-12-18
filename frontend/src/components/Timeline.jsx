import { getStatus } from '../utils/status';
import { formatDateTime } from '../utils/format';

/**
 * Shipment history (IMPLEMENTATION.md F-05), styled like the mockup: a dot on a vertical line,
 * "Status, Location" in the first line and "time, remarks" under it.
 * Renders events in the order given: the API already sorts them newest first (event_time desc, id desc).
 * @param {{ events: {id, status, location, remarks, eventTime}[] }} props
 */
export default function Timeline({ events }) {
  return (
    <ol className="timeline" aria-label="Tracking history">
      {events.map((event) => {
        const { label, colorVar } = getStatus(event.status);
        return (
          <li key={event.id} className="timeline__item" style={{ '--status-color': `var(${colorVar})` }}>
            <p className="timeline__title">
              <strong>{label}</strong>, {event.location}
            </p>
            <p className="timeline__meta">
              {/* Local time for reading; exact ISO value on hover (F-05 logic). */}
              <time dateTime={event.eventTime} title={event.eventTime}>
                {formatDateTime(event.eventTime)}
              </time>
              {event.remarks && `, ${event.remarks}`}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
