import { useId, useRef, useState } from 'react';
import { getStatus } from '../utils/status';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { INDIA_OUTLINE_PATH } from './indiaOutline';
import MapCard from './MapCard';
import { MAP_HEIGHT as HEIGHT, MAP_WIDTH as WIDTH, centreOn, isInView, spreadAround, viewBoxOf } from './mapView';
import { useMapZoom } from './useMapZoom';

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
// Hub "heat": a glow behind the hub dot, from this radius (one event today) up to MAX for the busiest hub.
const HEAT_MIN_RADIUS = 5;
const HEAT_MAX_RADIUS = 16;
// Distance between pins fanned out round one hub, in map units at the whole-map zoom (kept on screen when zooming).
const PIN_SPACING = 7;
// Seconds a "moving" dot takes to travel from a pin to its next hub.
const MOVE_SECONDS = 4;

// A gentle curve from a to b (quadratic Bézier with its control point pushed sideways).
function curve([x1, y1], [x2, y2]) {
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  return `M${x1} ${y1}Q${midX - (y2 - y1) * CURVE} ${midY + (x2 - x1) * CURVE} ${x2} ${y2}`;
}

// Square root, so a hub with 4× the events gets a glow twice as wide (area grows with the count).
function heatRadius(events, maxEvents) {
  if (events <= 0 || maxEvents <= 0) return 0;
  return HEAT_MIN_RADIUS + (HEAT_MAX_RADIUS - HEAT_MIN_RADIUS) * Math.sqrt(events / maxEvents);
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Card text for a hub: its name, then what is happening there. */
function hubLines(name, activity) {
  return [
    name,
    `${plural(activity?.shipmentsHere ?? 0, 'shipment')} here now`,
    `${plural(activity?.eventsToday ?? 0, 'event')} today`,
  ];
}

/**
 * SVG map of India with hubs, shipment pins and routes (IMPLEMENTATION.md E-02).
 *
 * Static by default (shipment detail, public tracking). With `interactive` (dashboard) it also has:
 * zoom (buttons, + and − keys, mouse wheel) and drag to pan; a card for the hovered or keyboard-selected
 * pin or hub; pins that glide to their new hub after a live update and a dot travelling towards the next
 * hub (both off under prefers-reduced-motion); and hub "heat" from `hubActivity`.
 * Keyboard: the map is ONE tab stop (100 pins as separate stops would trap keyboard users); arrow keys
 * move between pins, Enter opens one. Every shipment on the map is also in the Shipments list.
 *
 * @param {{
 *   hubs: { name: string, lat: number, lng: number }[],
 *   routes?: { id: number, title: string, status: string, stops: string[], reached: number,
 *              atRisk?: boolean, details?: string[] }[],
 *     stops = hub names in travel order; reached = index of the stop the shipment is at now
 *     (segments before it are drawn solid, after it dashed); details = card lines (default: [title])
 *   hubActivity?: { hub: string, eventsToday: number, shipmentsHere: number }[],
 *   showLines?: boolean, detailed?: boolean, interactive?: boolean, label: string,
 *   onPinClick?: (route) => void,
 * }} props
 */
export default function IndiaMap({
  hubs,
  routes = [],
  hubActivity = [],
  showLines = true,
  detailed = false,
  interactive = false,
  label,
  onPinClick,
}) {
  const svgRef = useRef(null);
  const helpId = useId();
  const { view, setView, zoomIn, zoomOut, resetZoom, dragHandlers, endedWithDrag, pixelsPerUnit } = useMapZoom(
    svgRef,
    interactive,
  );
  const reducedMotion = usePrefersReducedMotion();
  const [hovered, setHovered] = useState(null); // { kind: 'pin' | 'hub', key }
  const [selectedPinId, setSelectedPinId] = useState(null); // keyboard selection

  const position = new Map(hubs.map((hub) => [hub.name, project(hub)]));
  const known = (name) => position.has(name);
  const activityByHub = new Map(hubActivity.filter((row) => known(row.hub)).map((row) => [row.hub, row]));
  const maxEvents = Math.max(0, ...[...activityByHub.values()].map((row) => row.eventsToday));

  const labelled = new Set(MAJOR_HUBS.filter(known));
  if (detailed) routes.forEach((route) => route.stops.filter(known).forEach((stop) => labelled.add(stop)));
  const hubsShown = new Set([...labelled, ...activityByHub.keys()]); // dots: labelled hubs and busy ones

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

  // Several pins at one hub fan out round it, so each can be seen, hovered and clicked. Ordered by id
  // inside a hub, so a reload does not shuffle them.
  const pinsByHub = new Map();
  for (const route of [...pins].sort((a, b) => a.id - b.id)) {
    const hub = route.stops[route.reached];
    pinsByHub.set(hub, [...(pinsByHub.get(hub) ?? []), route]);
  }
  const pinPositions = new Map();
  for (const [hub, group] of pinsByHub) {
    group.forEach((route, index) => {
      pinPositions.set(route.id, spreadAround(position.get(hub), index, group.length, PIN_SPACING / view.scale));
    });
  }
  const pinPoint = (route) => pinPositions.get(route.id);

  // Keyboard order: west to east, so arrow keys move across the map the way it looks.
  const keyboardOrder = [...pins].sort((a, b) => pinPoint(a)[0] - pinPoint(b)[0] || a.id - b.id);
  const selectedPin = pins.find((route) => route.id === selectedPinId);

  // The card follows the mouse; without hover it shows the keyboard selection.
  let card = null;
  if (hovered?.kind === 'pin') {
    const route = pins.find((candidate) => candidate.id === hovered.key);
    if (route) card = { point: pinPoint(route), lines: route.details ?? [route.title] };
  } else if (hovered?.kind === 'hub' && known(hovered.key)) {
    card = { point: position.get(hovered.key), lines: hubLines(hovered.key, activityByHub.get(hovered.key)) };
  } else if (selectedPin) {
    card = { point: pinPoint(selectedPin), lines: selectedPin.details ?? [selectedPin.title] };
  }

  function selectPin(route) {
    setSelectedPinId(route.id);
    if (!isInView(view, pinPoint(route))) setView(centreOn(view, pinPoint(route)));
  }

  function handleKeyDown(event) {
    if (event.target !== event.currentTarget) return; // keys on the zoom buttons are theirs
    const index = keyboardOrder.findIndex((route) => route.id === selectedPinId);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step && keyboardOrder.length > 0) {
      event.preventDefault();
      const nextIndex = index === -1 ? (step > 0 ? 0 : keyboardOrder.length - 1) : index + step;
      selectPin(keyboardOrder[(nextIndex + keyboardOrder.length) % keyboardOrder.length]);
    } else if (event.key === 'Enter' && selectedPin && onPinClick) {
      event.preventDefault();
      onPinClick(selectedPin);
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomIn();
    } else if (event.key === '-') {
      event.preventDefault();
      zoomOut();
    } else if (event.key === '0') {
      event.preventDefault();
      resetZoom();
    } else if (event.key === 'Escape' && selectedPinId !== null) {
      event.stopPropagation();
      setSelectedPinId(null);
    }
  }

  const hoverProps = (kind, key) =>
    interactive ? { onMouseEnter: () => setHovered({ kind, key }), onMouseLeave: () => setHovered(null) } : {};
  // Everything on the map keeps its size on screen while zooming; only distances grow.
  const keepSize = (x, y) => ({ transform: `translate(${x}px, ${y}px) scale(${1 / view.scale})` });

  const svg = (
    // xMidYMin: when the box is taller than the map (stretched dashboard card), the map sits at the
    // top and the spare space falls below it, instead of an empty band above India.
    <svg
      ref={svgRef}
      viewBox={viewBoxOf(view)}
      preserveAspectRatio="xMidYMin meet"
      className={`india-map${detailed ? ' india-map--detailed' : ''}${interactive ? ' india-map--interactive' : ''}`}
      role="img"
      aria-label={label}
      {...dragHandlers}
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

      {/* Hub dots (and heat) under the pins, so a pin at a hub stays visible. */}
      {[...hubsShown].map((name) => {
        const [x, y] = position.get(name);
        const heat = heatRadius(activityByHub.get(name)?.eventsToday ?? 0, maxEvents);
        return (
          <g key={name} className="india-map__hub" data-hub={name} style={keepSize(x, y)} {...hoverProps('hub', name)}>
            {heat > 0 && <circle r={heat} className="india-map__heat" />}
            <circle r="3" className="india-map__hub-dot" />
            {/* Invisible, larger target so a small hub is easy to point at. */}
            {interactive && <circle r="8" className="india-map__hit" />}
          </g>
        );
      })}

      {/* Moving dots: from each pin towards its next hub, while it is on its way (not when delayed). */}
      {interactive &&
        showLines &&
        !reducedMotion &&
        pins.map((route) => {
          const next = route.stops[route.reached + 1];
          if (route.status === DRAW_LAST || !known(next) || next === route.stops[route.reached]) return null;
          return (
            <circle key={`move-${route.id}`} r={2.5 / view.scale} className="india-map__mover">
              <animateMotion
                dur={`${MOVE_SECONDS}s`}
                repeatCount="indefinite"
                path={curve(pinPoint(route), position.get(next))}
              />
            </circle>
          );
        })}

      {pins.map((route) => {
        const [x, y] = pinPoint(route);
        const color = `var(${getStatus(route.status).colorVar})`;
        const classes = ['india-map__pin'];
        if (onPinClick) classes.push('india-map__pin--link');
        if (route.id === selectedPinId) classes.push('india-map__pin--selected');
        return (
          <g
            key={route.id}
            className={classes.join(' ')}
            data-pin-id={route.id}
            style={keepSize(x, y)} // a CSS transform, so a new position glides there (transition in CSS)
            onClick={onPinClick ? () => !endedWithDrag() && onPinClick(route) : undefined}
            {...hoverProps('pin', route.id)}
          >
            {!interactive && <title>{route.title}</title>}
            <circle r={detailed ? 10 : 8} fill={color} className="india-map__halo" />
            <circle r={detailed ? 5 : 4} fill={color} className="india-map__dot" />
            {/* A-16: predicted after the ETA. The card and the text beside the map say so in words too. */}
            {route.atRisk && <circle r={detailed ? 9 : 7} className="india-map__risk-ring" />}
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
            x={left ? -7 : 7}
            y={4}
            style={keepSize(x, y)}
            textAnchor={left ? 'end' : 'start'}
            className="india-map__hub-name"
          >
            {name}
          </text>
        );
      })}

      {interactive && card && (
        <MapCard point={card.point} lines={card.lines} view={view} mapWidth={WIDTH} pixelsPerUnit={pixelsPerUnit} />
      )}
    </svg>
  );

  if (!interactive) return svg;

  return (
    <div
      className="india-map-frame"
      tabIndex={0}
      role="group"
      aria-label="Network map"
      aria-describedby={helpId}
      onKeyDown={handleKeyDown}
    >
      {svg}
      <p id={helpId} className="visually-hidden">
        Arrow keys move between shipments, Enter opens the selected one. Plus and minus zoom, 0 shows the whole map.
      </p>
      {/* Announces the selected pin: the card itself is hidden from screen readers. */}
      <p className="visually-hidden" aria-live="polite">
        {selectedPin ? (selectedPin.details ?? [selectedPin.title]).join(', ') : ''}
      </p>
      <div className="india-map__zoom" role="group" aria-label="Zoom">
        <button type="button" className="india-map__zoom-button" onClick={zoomIn} aria-label="Zoom in">
          +
        </button>
        <button type="button" className="india-map__zoom-button" onClick={zoomOut} aria-label="Zoom out">
          −
        </button>
        <button type="button" className="india-map__zoom-button" onClick={resetZoom} aria-label="Show the whole map">
          ⤢
        </button>
      </div>
    </div>
  );
}
