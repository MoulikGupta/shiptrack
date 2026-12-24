import { getStatus } from '../utils/status';
import { INDIA_OUTLINE_PATH } from './indiaOutline';

const WIDTH = 460;
const HEIGHT = 505;
// Projection from IMPLEMENTATION.md E-02: longitude/latitude -> SVG units.
const project = ({ lat, lng }) => [(lng - 68) * 14 + 20, (37.5 - lat) * 15 + 20];
// How far a route bends sideways, as a share of its length (straight lines on top of each other are unreadable).
const CURVE = 0.18;
// Always labelled, so the map is readable even with no routes (E-02).
const MAJOR_HUBS = ['Delhi', 'Mumbai', 'Kolkata', 'Chennai', 'Bengaluru', 'Hyderabad'];
// Labels go right of the dot, except where a close neighbour is on the right (Chennai is ~40 units from Bengaluru).
const LABEL_ON_LEFT = new Set(['Bengaluru']);
// Delayed pins are drawn last, so they are never hidden under others.
const DRAW_LAST = 'delayed';

// A gentle curve from a to b (quadratic Bézier with its control point pushed sideways).
function curve([x1, y1], [x2, y2]) {
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  return `M${x1} ${y1}Q${midX - (y2 - y1) * CURVE} ${midY + (x2 - x1) * CURVE} ${x2} ${y2}`;
}

/**
 * SVG map of India with hubs, shipment pins and routes (IMPLEMENTATION.md E-02).
 * The map is a picture for sighted mouse users; every shipment on it is also reachable from a list,
 * so pins are not keyboard stops (100 of them would trap keyboard users).
 *
 * @param {{
 *   hubs: { name: string, lat: number, lng: number }[],
 *   routes?: { id: number, title: string, status: string, stops: string[], reached: number }[],
 *     stops = hub names in travel order; reached = index of the stop the shipment is at now
 *     (segments before it are drawn solid, after it dashed)
 *   showLines?: boolean, detailed?: boolean, label: string,
 *   onPinClick?: (route) => void,
 * }} props
 */
export default function IndiaMap({ hubs, routes = [], showLines = true, detailed = false, label, onPinClick }) {
  const position = new Map(hubs.map((hub) => [hub.name, project(hub)]));
  const known = (name) => position.has(name);

  const labelled = new Set(MAJOR_HUBS.filter(known));
  if (detailed) routes.forEach((route) => route.stops.filter(known).forEach((stop) => labelled.add(stop)));

  const segments = [];
  if (showLines) {
    for (const route of routes) {
      route.stops.forEach((stop, index) => {
        const next = route.stops[index + 1];
        if (next === undefined || next === stop || !known(stop) || !known(next)) return;
        segments.push({
          key: `${route.id}-${index}`,
          d: curve(position.get(stop), position.get(next)),
          done: index < route.reached,
        });
      });
    }
  }

  const pins = routes
    .filter((route) => known(route.stops[route.reached]))
    .sort((a, b) => Number(a.status === DRAW_LAST) - Number(b.status === DRAW_LAST));

  return (
    // xMidYMin: when the box is taller than the map (stretched dashboard card), the map sits at the
    // top and the spare space falls below it, instead of an empty band above India.
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMin meet"
      className={`india-map${detailed ? ' india-map--detailed' : ''}`}
      role="img"
      aria-label={label}
    >
      <defs>
        <pattern id="india-map-dots" width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" className="india-map__grid-dot" />
        </pattern>
      </defs>
      <rect width={WIDTH} height={HEIGHT} fill="url(#india-map-dots)" />
      <path d={INDIA_OUTLINE_PATH} className="india-map__land" />

      {segments.map((segment) => (
        <path
          key={segment.key}
          d={segment.d}
          className={segment.done ? 'india-map__route india-map__route--done' : 'india-map__route'}
        />
      ))}

      {/* Hub dots under the pins, so a pin at a labelled hub stays visible. */}
      {[...labelled].map((name) => {
        const [x, y] = position.get(name);
        return <circle key={name} cx={x} cy={y} r="3" className="india-map__hub-dot" />;
      })}

      {pins.map((route) => {
        const [x, y] = position.get(route.stops[route.reached]);
        const color = `var(${getStatus(route.status).colorVar})`;
        return (
          <g
            key={route.id}
            className={onPinClick ? 'india-map__pin india-map__pin--link' : 'india-map__pin'}
            onClick={onPinClick ? () => onPinClick(route) : undefined}
          >
            <title>{route.title}</title>
            <circle cx={x} cy={y} r={detailed ? 10 : 8} fill={color} className="india-map__halo" />
            <circle cx={x} cy={y} r={detailed ? 5 : 4} fill={color} className="india-map__dot" />
          </g>
        );
      })}

      {/* Hub names last, on top of pins; the outline in the land colour keeps them readable. */}
      {[...labelled].map((name) => {
        const [x, y] = position.get(name);
        const left = LABEL_ON_LEFT.has(name);
        return (
          <text
            key={name}
            x={left ? x - 7 : x + 7}
            y={y + 4}
            textAnchor={left ? 'end' : 'start'}
            className="india-map__hub-name"
          >
            {name}
          </text>
        );
      })}
    </svg>
  );
}
