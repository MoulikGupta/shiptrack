const { canTransition } = require('../src/modules/shipments/transitions');

// The F-07 matrix, written out row by row so it can be compared with the spec at a glance.
// Columns: in_transit, out_for_delivery, delayed, delivered.
const MATRIX = {
  created: [true, false, false, false],
  in_transit: [true, true, true, true],
  out_for_delivery: [false, false, true, true],
  delayed: [true, true, false, false],
  delivered: [false, false, false, false],
};
const TARGETS = ['in_transit', 'out_for_delivery', 'delayed', 'delivered'];

const cases = Object.entries(MATRIX).flatMap(([from, allowed]) =>
  TARGETS.map((to, index) => [from, to, allowed[index]]),
);

describe('status transition matrix (F-07)', () => {
  it.each(cases)('%s → %s allowed: %s', (from, to, expected) => {
    expect(canTransition(from, to)).toBe(expected);
  });

  it('never allows going back to created', () => {
    for (const from of Object.keys(MATRIX)) {
      expect(canTransition(from, 'created')).toBe(false);
    }
  });
});
