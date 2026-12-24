// Small info card next to a hovered or keyboard-selected pin or hub on IndiaMap (E-02 extension).
// It is HTML inside the SVG (<foreignObject>), so text wraps and uses the normal page styles.

const CARD_WIDTH = 168;
const CARD_HEIGHT = 96;
const GAP = 10; // screen pixels between the pin and the card

/**
 * @param {{ point: [number, number], lines: string[], view: { cx, cy, scale }, mapWidth: number,
 *   pixelsPerUnit: number }} props
 *   lines[0] is the heading. pixelsPerUnit = how large the whole map is drawn on screen; with the zoom
 *   it says how many map units one screen pixel is, so the card keeps the same size on screen.
 */
export default function MapCard({ point, lines, view, mapWidth, pixelsPerUnit }) {
  const [x, y] = point;
  const size = 1 / (view.scale * pixelsPerUnit); // map units per screen pixel
  const width = CARD_WIDTH * size;
  const height = CARD_HEIGHT * size;
  const visibleRight = view.cx + mapWidth / view.scale / 2;
  // Right of the point, or left of it when there is no room before the edge of what is visible.
  const left = x + GAP * size + width > visibleRight ? x - GAP * size - width : x + GAP * size;
  const [heading, ...rest] = lines;

  return (
    <foreignObject x={left} y={y - height / 2} width={width} height={height} className="map-card__frame">
      <div
        className="map-card"
        style={{ width: CARD_WIDTH, transform: `scale(${size})`, transformOrigin: '0 0' }}
        aria-hidden="true" // the same text is announced by the map's live region
      >
        <p className="map-card__heading">{heading}</p>
        {rest.map((line) => (
          <p key={line} className="map-card__line">
            {line}
          </p>
        ))}
      </div>
    </foreignObject>
  );
}
