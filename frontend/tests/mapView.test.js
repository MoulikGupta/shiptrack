import { describe, expect, it } from 'vitest';
import {
  FULL_VIEW,
  MAX_SCALE,
  centreOn,
  clampView,
  isInView,
  panView,
  pixelsToMapUnits,
  screenToMap,
  spreadAround,
  viewBoxOf,
  zoomView,
} from '../src/components/mapView';

describe('map zoom and pan maths', () => {
  it('shows the whole map at scale 1', () => {
    expect(viewBoxOf(FULL_VIEW)).toBe('0 0 460 505');
  });

  it('never zooms out past the whole map or in past the maximum', () => {
    expect(zoomView(FULL_VIEW, 0.5)).toEqual(FULL_VIEW);
    expect(zoomView(FULL_VIEW, 100).scale).toBe(MAX_SCALE);
  });

  it('keeps the point under the mouse in place while zooming', () => {
    const point = [100, 150];
    const zoomed = zoomView(FULL_VIEW, 2, point);
    // At scale 1 the point is 130 left of the centre; at scale 2 the same screen spot is 65 map units away.
    expect(zoomed.scale).toBe(2);
    expect(zoomed.cx).toBeCloseTo(100 + (230 - 100) / 2);
    expect(zoomed.cy).toBeCloseTo(150 + (252.5 - 150) / 2);
  });

  it('cannot pan the visible box off the map', () => {
    const zoomed = zoomView(FULL_VIEW, 2);
    expect(panView(zoomed, 10000, 10000)).toEqual({ scale: 2, cx: 115, cy: 126.25 });
    expect(clampView({ cx: -50, cy: 900, scale: 2 })).toEqual({ scale: 2, cx: 115, cy: 378.75 });
  });

  it('centres on a point and knows what is in view', () => {
    const zoomed = { cx: 115, cy: 126.25, scale: 2 }; // top-left quarter
    expect(isInView(zoomed, [400, 450])).toBe(false);
    const moved = centreOn(zoomed, [400, 450]);
    expect(isInView(moved, [400, 450])).toBe(true);
  });

  it('converts mouse positions when the map is centred inside a wider box', () => {
    // 920 px wide, 505 px tall: the map is drawn 1 px per unit with 230 px empty on each side.
    const rect = { width: 920, height: 505 };
    expect(screenToMap(rect, FULL_VIEW, [230, 0])).toEqual([0, 0]);
    expect(screenToMap(rect, FULL_VIEW, [690, 505])).toEqual([460, 505]);
    expect(pixelsToMapUnits(rect, FULL_VIEW, 10)).toBe(10);
    expect(pixelsToMapUnits({ width: 920, height: 505 }, { ...FULL_VIEW, scale: 2 }, 10)).toBe(5);
  });

  it('does not divide by zero before the map has a size on screen', () => {
    expect(screenToMap({ width: 0, height: 0 }, FULL_VIEW, [10, 10])).toEqual([230, 252.5]);
    expect(pixelsToMapUnits({ width: 0, height: 0 }, FULL_VIEW, 10)).toBe(0);
  });

  it('leaves a single pin on its hub and fans several out without overlaps', () => {
    expect(spreadAround([100, 100], 0, 1, 7)).toEqual([100, 100]);

    const points = Array.from({ length: 12 }, (_, index) => spreadAround([100, 100], index, 12, 7));
    for (const [i, a] of points.entries()) {
      for (const b of points.slice(i + 1)) {
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(4); // more than a pin dot apart
      }
    }
    // They stay close to the hub: the 12th is within sqrt(12) spacings.
    expect(Math.max(...points.map(([x, y]) => Math.hypot(x - 100, y - 100)))).toBeLessThan(7 * Math.sqrt(12));
  });
});
