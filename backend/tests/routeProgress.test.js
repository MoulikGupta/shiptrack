// Route progress and predicted arrival (ADVANCED_TRACK A-16): the pure calculation, with a fixed "now".
const { describeRoute } = require('../src/modules/routePlan/progress');

const HOUR = 60 * 60 * 1000;
const T0 = new Date('2026-12-20T04:30:00Z'); // 10:00 in Kolkata
const at = (hours) => new Date(T0.getTime() + hours * HOUR).toISOString();
const plan = (...hubs) => hubs.map(([hub, hours], index) => ({ seq: index + 1, hub, plannedArrival: at(hours) }));
const DELHI_JAIPUR_MUMBAI = plan(['Delhi', 0], ['Jaipur', 24], ['Mumbai', 48]);

// Events are given oldest first here and reversed, because the API keeps them newest first.
function shipment(events, { status = 'in_transit', expectedDeliveryDate = '2026-12-22' } = {}) {
  const list = events.map(([location, hours, eventStatus = 'in_transit']) => ({
    location,
    eventTime: at(hours),
    status: eventStatus,
  }));
  return { status, expectedDeliveryDate, events: list.reverse() };
}

const describe24 = (stops, ship, nowHours, timeZone = 'Asia/Kolkata') =>
  describeRoute(stops, ship, new Date(at(nowHours)), timeZone);

describe('describeRoute', () => {
  it('returns null when the shipment has no plan', () => {
    expect(describe24([], shipment([['Delhi', 0, 'created']]), 1)).toBeNull();
  });

  it('predicts the planned arrival while the shipment is on time', () => {
    const route = describe24(DELHI_JAIPUR_MUMBAI, shipment([['Delhi', 0, 'created']], { status: 'created' }), 12);

    expect(route.currentStop).toBe(0);
    expect(route.stops.map((stop) => stop.reached)).toEqual([true, false, false]);
    expect(route.stops[0].actualArrival).toBe(at(0));
    expect(route.predictedArrival).toBe(at(48));
    expect(route.lateMinutes).toBe(0);
    expect(route.atRisk).toBe(false);
  });

  it('shifts the rest of the plan by how late the last stop was reached', () => {
    const route = describe24(
      DELHI_JAIPUR_MUMBAI,
      shipment([
        ['Delhi', 0, 'created'],
        ['Jaipur', 29],
      ]),
      30,
    );

    expect(route.currentStop).toBe(1);
    expect(route.lateMinutes).toBe(300);
    expect(route.predictedArrival).toBe(at(53));
  });

  it('counts the time past an overdue next stop, even before any event says so', () => {
    const route = describe24(DELHI_JAIPUR_MUMBAI, shipment([['Delhi', 0, 'created']]), 34);

    expect(route.currentStop).toBe(0);
    expect(route.lateMinutes).toBe(600);
    expect(route.predictedArrival).toBe(at(58));
  });

  it('predicts an earlier arrival when a stop is reached early', () => {
    const route = describe24(
      DELHI_JAIPUR_MUMBAI,
      shipment([
        ['Delhi', 0, 'created'],
        ['Jaipur', 20],
      ]),
      21,
    );

    expect(route.lateMinutes).toBe(-240);
    expect(route.predictedArrival).toBe(at(44));
  });

  it('treats stops between two recorded hubs as passed, without an arrival time', () => {
    const stops = plan(['Delhi', 0], ['Jaipur', 12], ['Ahmedabad', 30], ['Mumbai', 48]);
    const route = describe24(
      stops,
      shipment([
        ['Delhi', 0, 'created'],
        ['Ahmedabad', 30],
      ]),
      31,
    );

    expect(route.currentStop).toBe(2);
    expect(route.stops[1]).toMatchObject({ hub: 'Jaipur', reached: true, actualArrival: null });
  });

  it('ignores events at hubs off the plan or already passed', () => {
    const events = [
      ['Delhi', 0, 'created'],
      ['Jaipur', 24],
      ['Pune', 25],
      ['Delhi', 26, 'delayed'],
    ];
    const route = describe24(DELHI_JAIPUR_MUMBAI, shipment(events), 27);

    expect(route.currentStop).toBe(1);
    expect(route.stops[1].actualArrival).toBe(at(24));
  });

  it('marks every stop reached once delivered and reports the real arrival', () => {
    const events = [
      ['Delhi', 0, 'created'],
      ['Jaipur', 24],
      ['Mumbai', 50, 'delivered'],
    ];
    const route = describe24(DELHI_JAIPUR_MUMBAI, shipment(events, { status: 'delivered' }), 60);

    expect(route.currentStop).toBe(2);
    expect(route.stops.every((stop) => stop.reached)).toBe(true);
    expect(route.predictedArrival).toBe(at(50));
    expect(route.lateMinutes).toBe(120);
    expect(route.atRisk).toBe(false);
  });

  it('uses the delivered event time when delivery was recorded away from the last stop', () => {
    const events = [
      ['Delhi', 0, 'created'],
      ['Jaipur', 47, 'delivered'],
    ];
    const route = describe24(DELHI_JAIPUR_MUMBAI, shipment(events, { status: 'delivered' }), 48);

    expect(route.stops[2].actualArrival).toBe(at(47));
    expect(route.predictedArrival).toBe(at(47));
  });

  it('flags a shipment at risk when the predicted day is after its ETA, in the app timezone', () => {
    // Planned arrival 2026-12-22 04:30 UTC; 15 h late → 19:30 UTC = 01:00 on 23 Dec in Kolkata.
    const late = shipment(
      [
        ['Delhi', 0, 'created'],
        ['Jaipur', 39],
      ],
      { expectedDeliveryDate: '2026-12-22' },
    );

    expect(describe24(DELHI_JAIPUR_MUMBAI, late, 40).atRisk).toBe(true);
    expect(describe24(DELHI_JAIPUR_MUMBAI, late, 40, 'UTC').atRisk).toBe(false);
  });

  it('never flags a shipment without an ETA', () => {
    const late = shipment(
      [
        ['Delhi', 0, 'created'],
        ['Jaipur', 80],
      ],
      { expectedDeliveryDate: null },
    );

    expect(describe24(DELHI_JAIPUR_MUMBAI, late, 81).atRisk).toBe(false);
  });
});
