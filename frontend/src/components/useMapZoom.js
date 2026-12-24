import { useCallback, useEffect, useRef, useState } from 'react';
import { FULL_VIEW, ZOOM_STEP, panView, pixelsToMapUnits, screenToMap, zoomView } from './mapView';

// Before the map has a size on screen (and in tests without layout), assume 1 px per map unit.
const DEFAULT_PIXELS_PER_UNIT = 1;

// A press that moves less than this is a click (open the pin), not a drag (pan the map).
const DRAG_THRESHOLD_PX = 4;
// One wheel "notch" zooms by this much; trackpads send many small events, so it stays gentle.
const WHEEL_ZOOM = 1.15;

/**
 * Zoom (buttons, keyboard, mouse wheel) and pan (drag) for IndiaMap. Off unless `enabled`.
 * @param svgRef ref to the <svg>, needed for the wheel listener and for its size on screen
 * @returns {{ view, setView, zoomIn, zoomOut, resetZoom, dragHandlers, endedWithDrag: () => boolean,
 *   pixelsPerUnit: number }} pixelsPerUnit = screen pixels per map unit at the whole-map zoom
 */
export function useMapZoom(svgRef, enabled) {
  const [view, setView] = useState(FULL_VIEW);
  const [pixelsPerUnit, setPixelsPerUnit] = useState(DEFAULT_PIXELS_PER_UNIT);
  const drag = useRef(null); // { x, y, moved } while the mouse button is down
  const dragged = useRef(false); // the last press was a drag: ignore the click that follows

  const zoomIn = useCallback(() => setView((current) => zoomView(current, ZOOM_STEP)), []);
  const zoomOut = useCallback(() => setView((current) => zoomView(current, 1 / ZOOM_STEP)), []);
  const resetZoom = useCallback(() => setView(FULL_VIEW), []);

  // The map is drawn larger or smaller than its 460 units depending on the card it sits in; things that
  // must keep a fixed size on screen (the hover card) need to know by how much.
  useEffect(() => {
    const svg = svgRef.current;
    if (!enabled || !svg || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      const rect = svg.getBoundingClientRect();
      const measured = pixelsToMapUnits(rect, FULL_VIEW, 1);
      setPixelsPerUnit(measured > 0 ? 1 / measured : DEFAULT_PIXELS_PER_UNIT);
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [svgRef, enabled]);

  // React registers wheel listeners as passive, so preventDefault (stop the page scrolling) needs
  // a listener added by hand.
  useEffect(() => {
    const svg = svgRef.current;
    if (!enabled || !svg) return undefined;
    const handleWheel = (event) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const factor = event.deltaY < 0 ? WHEEL_ZOOM : 1 / WHEEL_ZOOM;
      setView((current) =>
        zoomView(current, factor, screenToMap(rect, current, [event.clientX - rect.left, event.clientY - rect.top])),
      );
    };
    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, [svgRef, enabled]);

  const dragHandlers = enabled
    ? {
        onPointerDown: (event) => {
          if (event.button !== 0) return;
          drag.current = { x: event.clientX, y: event.clientY, moved: false };
          dragged.current = false;
        },
        onPointerMove: (event) => {
          const start = drag.current;
          if (!start) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
          start.moved = true;
          const rect = svgRef.current.getBoundingClientRect();
          setView((current) =>
            panView(current, pixelsToMapUnits(rect, current, dx), pixelsToMapUnits(rect, current, dy)),
          );
          drag.current = { x: event.clientX, y: event.clientY, moved: true };
        },
        onPointerUp: () => {
          dragged.current = Boolean(drag.current?.moved);
          drag.current = null;
        },
        onPointerLeave: () => {
          drag.current = null;
        },
      }
    : {};

  const endedWithDrag = useCallback(() => dragged.current, []);

  return { view, setView, zoomIn, zoomOut, resetZoom, dragHandlers, endedWithDrag, pixelsPerUnit };
}
