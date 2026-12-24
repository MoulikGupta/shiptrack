// Zoom and pan maths for IndiaMap (E-02 extension). Pure functions, so they are easy to test.
// A "view" is the part of the map on screen: its centre (cx, cy, in map units) and a zoom scale.

export const MAP_WIDTH = 460;
export const MAP_HEIGHT = 505;
export const MIN_SCALE = 1;
export const MAX_SCALE = 4;
// Each zoom button press or keyboard +/- multiplies or divides the scale by this.
export const ZOOM_STEP = 1.5;

export const FULL_VIEW = Object.freeze({ cx: MAP_WIDTH / 2, cy: MAP_HEIGHT / 2, scale: MIN_SCALE });

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** Keeps the scale in range and the visible box inside the map (no panning off into empty space). */
export function clampView({ cx, cy, scale }) {
  const safeScale = clamp(scale, MIN_SCALE, MAX_SCALE);
  const halfWidth = MAP_WIDTH / safeScale / 2;
  const halfHeight = MAP_HEIGHT / safeScale / 2;
  return {
    scale: safeScale,
    cx: clamp(cx, halfWidth, MAP_WIDTH - halfWidth),
    cy: clamp(cy, halfHeight, MAP_HEIGHT - halfHeight),
  };
}

/** The SVG viewBox for a view: "x y width height". */
export function viewBoxOf(view) {
  const width = MAP_WIDTH / view.scale;
  const height = MAP_HEIGHT / view.scale;
  return `${view.cx - width / 2} ${view.cy - height / 2} ${width} ${height}`;
}

/**
 * Zooms by `factor`, keeping the map point `[x, y]` (e.g. under the mouse) at the same place on screen.
 * Without a point it zooms around the centre.
 */
export function zoomView(view, factor, point = [view.cx, view.cy]) {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  const ratio = view.scale / scale; // how much the distance from the point to the centre grows
  const [x, y] = point;
  return clampView({ scale, cx: x + (view.cx - x) * ratio, cy: y + (view.cy - y) * ratio });
}

/** Moves the view by a distance in map units (dragging the map right moves the centre left). */
export function panView(view, dx, dy) {
  return clampView({ ...view, cx: view.cx - dx, cy: view.cy - dy });
}

/** Centres the view on a point without changing the zoom (keyboard users reaching an off-screen pin). */
export function centreOn(view, [x, y]) {
  return clampView({ ...view, cx: x, cy: y });
}

/** True when the point is inside the visible part of the map. */
export function isInView(view, [x, y]) {
  const halfWidth = MAP_WIDTH / view.scale / 2;
  const halfHeight = MAP_HEIGHT / view.scale / 2;
  return Math.abs(x - view.cx) <= halfWidth && Math.abs(y - view.cy) <= halfHeight;
}

/**
 * How many screen pixels one map unit takes, and where the map starts inside the SVG box.
 * The SVG keeps its aspect ratio (preserveAspectRatio="xMidYMin meet"): it is centred across and
 * starts at the top, so a box wider than the map has empty margins left and right.
 * @param {{ width: number, height: number }} rect the SVG element's size on screen
 */
function screenScale(rect, view) {
  const width = MAP_WIDTH / view.scale;
  const height = MAP_HEIGHT / view.scale;
  const pixelsPerUnit = Math.min(rect.width / width, rect.height / height);
  return { pixelsPerUnit, offsetX: (rect.width - width * pixelsPerUnit) / 2, width, height };
}

/** A mouse position (relative to the SVG's top-left corner, in px) as map coordinates. */
export function screenToMap(rect, view, [px, py]) {
  const { pixelsPerUnit, offsetX, width, height } = screenScale(rect, view);
  if (!pixelsPerUnit) return [view.cx, view.cy];
  return [view.cx - width / 2 + (px - offsetX) / pixelsPerUnit, view.cy - height / 2 + py / pixelsPerUnit];
}

/** A drag distance in screen pixels as a distance in map units. */
export function pixelsToMapUnits(rect, view, pixels) {
  const { pixelsPerUnit } = screenScale(rect, view);
  return pixelsPerUnit ? pixels / pixelsPerUnit : 0;
}

// The "golden angle" in radians: turning by it each step spreads points evenly round a centre.
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Where the `index`-th of `count` pins at the same hub goes, so they do not cover each other.
 * One pin stays on the hub; more fan out in a sunflower spiral (each further out and turned by the
 * golden angle), which stays round and tidy for any count.
 * @param spacing distance between neighbouring pins, in map units
 */
export function spreadAround([x, y], index, count, spacing) {
  if (count <= 1) return [x, y];
  const radius = spacing * Math.sqrt(index + 0.5);
  const angle = index * GOLDEN_ANGLE;
  return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
}
