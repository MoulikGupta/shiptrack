import { formatNumber } from '../utils/format';
import { STATUSES } from '../utils/status';

const PERCENT = 100;

/**
 * One bar split by status, in lifecycle order, with a legend of counts (F-08 "Shipments by status").
 * The bar is decoration for sighted users; the legend list carries every number as text.
 * @param {{ counts: Record<string, number> }} props counts keyed by status (created, in_transit …)
 */
export default function StackedStatusBar({ counts }) {
  const total = STATUSES.reduce((sum, s) => sum + (counts[s.key] ?? 0), 0);
  const share = (count) => (total > 0 ? Math.round((count / total) * PERCENT) : 0);

  return (
    <div className="status-bar">
      {total > 0 && (
        <div className="status-bar__track" aria-hidden="true">
          {STATUSES.filter((s) => counts[s.key] > 0).map((s) => (
            <span
              key={s.key}
              className="status-bar__segment"
              style={{ flexGrow: counts[s.key], background: `var(${s.colorVar})` }}
              title={`${s.label}: ${formatNumber(counts[s.key])} (${share(counts[s.key])}%)`}
            />
          ))}
        </div>
      )}
      <ul className="chart-legend">
        {STATUSES.map((s) => (
          <li key={s.key} className="chart-legend__item">
            <span className="chart-legend__swatch" style={{ background: `var(${s.colorVar})` }} aria-hidden="true" />
            <span>{s.label}</span>
            <span className="chart-legend__value">
              {formatNumber(counts[s.key] ?? 0)} <span className="muted">({share(counts[s.key] ?? 0)}%)</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
