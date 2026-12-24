import { useEffect, useRef, useState } from 'react';
import { formatNumber, formatShortDate } from '../utils/format';

// The chart is drawn at its real pixel width (measured below), so text stays 12 px on phones.
const DEFAULT_WIDTH = 600;
const MIN_WIDTH = 280;
const HEIGHT = 200;
const PAD = { top: 12, right: 24, bottom: 24, left: 36 };
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;
// Below this width, label every third day instead of every second so labels never touch.
const NARROW_WIDTH = 480;
// At most this many date labels, so long series (52 weeks on Insights) do not overlap.
const MAX_LABELS = 8;
const MAX_LABELS_NARROW = 5;

// Round the top of the y axis up to a "nice" number (4, 10, 20, 50 …) so gridlines are readable.
function niceMax(value) {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((m) => m * magnitude >= value);
  return step * magnitude;
}

/**
 * One-series area chart for counts per day (F-08 "Deliveries, last 14 days").
 * Accessible: role="img" with a summary label, plus a visually hidden table of every value.
 * Hover (or touch) shows a crosshair and a tooltip for the nearest day.
 * @param {{ data: { date: string, count: number }[], title: string, unit: string, colorVar: string }} props
 */
export default function AreaChart({ data, title, unit, colorVar }) {
  const svgRef = useRef(null);
  const wrapperRef = useRef(null);
  const [hovered, setHovered] = useState(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);

  // Follow the container's width (window resize, rotating a phone).
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined; // e.g. the test environment
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(MIN_WIDTH, Math.round(entry.contentRect.width))),
    );
    observer.observe(wrapperRef.current);
    return () => observer.disconnect();
  }, []);

  const plotWidth = width - PAD.left - PAD.right;
  const narrow = width < NARROW_WIDTH;
  const labelEvery = Math.max(narrow ? 3 : 2, Math.ceil(data.length / (narrow ? MAX_LABELS_NARROW : MAX_LABELS)));

  const max = niceMax(Math.max(...data.map((d) => d.count)));
  const step = data.length > 1 ? plotWidth / (data.length - 1) : 0;
  const x = (index) => PAD.left + index * step;
  const y = (count) => PAD.top + PLOT_H - (count / max) * PLOT_H;

  const points = data.map((d, index) => `${x(index)},${y(d.count)}`);
  const line = `M${points.join(' L')}`;
  const area = `${line} L${x(data.length - 1)},${PAD.top + PLOT_H} L${x(0)},${PAD.top + PLOT_H} Z`;
  const ticks = [0, max / 2, max];

  const total = data.reduce((sum, d) => sum + d.count, 0);
  const busiest = data.reduce((best, d) => (d.count > best.count ? d : best), data[0]);
  const summary = `${title}: ${formatNumber(total)} ${unit} in total; most on ${formatShortDate(busiest.date)} (${formatNumber(busiest.count)}).`;

  // Nearest day to the pointer, converting screen pixels back to SVG units.
  function handlePointerMove(event) {
    const box = svgRef.current.getBoundingClientRect();
    const svgX = ((event.clientX - box.left) / box.width) * width;
    const index = Math.round((svgX - PAD.left) / step);
    setHovered(Math.min(data.length - 1, Math.max(0, index)));
  }

  const point = hovered === null ? null : data[hovered];
  const color = `var(${colorVar})`;

  return (
    <div className="area-chart" ref={wrapperRef}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="area-chart__svg"
        role="img"
        aria-label={summary}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHovered(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="chart__grid" />
            <text x={PAD.left - 8} y={y(tick)} className="chart__label" textAnchor="end" dominantBaseline="middle">
              {formatNumber(tick)}
            </text>
          </g>
        ))}
        {/* Label every second (or third) day, ending with today, so labels never collide. */}
        {data.map((d, index) =>
          (data.length - 1 - index) % labelEvery === 0 ? (
            <text key={d.date} x={x(index)} y={HEIGHT - 6} className="chart__label" textAnchor="middle">
              {formatShortDate(d.date)}
            </text>
          ) : null,
        )}
        <path d={area} fill={color} className="area-chart__area" />
        <path d={line} stroke={color} className="area-chart__line" />
        {point && (
          <g>
            <line x1={x(hovered)} x2={x(hovered)} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart__crosshair" />
            <circle cx={x(hovered)} cy={y(point.count)} r="5" fill={color} className="chart__dot" />
          </g>
        )}
      </svg>
      {point && (
        <div className="chart__tooltip" style={{ left: `${(x(hovered) / width) * 100}%` }} aria-hidden="true">
          <strong>{formatNumber(point.count)}</strong> {unit} · {formatShortDate(point.date)}
        </div>
      )}
      {/* The same numbers as a table, for screen readers (F-08 §10). */}
      <table className="visually-hidden">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">{unit}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.date}>
              <td>{formatShortDate(d.date)}</td>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
