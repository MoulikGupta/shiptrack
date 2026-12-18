import { formatNumber } from '../utils/format';

/**
 * Ranked horizontal bars, one hue (F-08 "Active shipments by hub"). Each row is plain text
 * ("Mumbai 91") with the bar beside it, so the numbers never depend on colour.
 * @param {{ rows: { label: string, value: number }[], colorVar: string, unit: string }} props
 */
export default function HorizontalBars({ rows, colorVar, unit }) {
  const max = Math.max(...rows.map((row) => row.value), 1);
  return (
    <ul className="hbars">
      {rows.map((row) => (
        <li key={row.label} className="hbars__row">
          <span className="hbars__label">{row.label}</span>
          <span className="hbars__track" aria-hidden="true">
            <span
              className="hbars__bar"
              style={{ width: `${(row.value / max) * 100}%`, background: `var(${colorVar})` }}
              title={`${row.label}: ${formatNumber(row.value)} ${unit}`}
            />
          </span>
          <span className="hbars__value">{formatNumber(row.value)}</span>
        </li>
      ))}
    </ul>
  );
}
