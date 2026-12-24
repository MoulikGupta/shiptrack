// Insights (ADVANCED_TRACK A-09). Acceptance: the numbers match values worked out by hand on a small
// fixture. The fixture lives in March 2020, so shipments other tests create "now" never fall inside
// the period. Times are UTC; APP_TIMEZONE is Asia/Kolkata (IST = UTC + 5:30).
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const PERIOD = { from: '2020-03-02', to: '2020-03-15' }; // Monday 2 March – Sunday 15 March
let viewer;
let operator;

// [status, location, UTC time]
const FIXTURE = {
  // A: on time. Delhi dwell 6 h (created → in transit), Mumbai dwell 4 h. Transit 10:30 2nd → 08:30 4th = 46 h.
  A: {
    route: ['Delhi', 'Mumbai', '2020-03-05'],
    events: [
      ['created', 'Delhi', '2020-03-02T04:30:00Z'],
      ['in_transit', 'Delhi', '2020-03-02T10:30:00Z'],
      ['in_transit', 'Jaipur', '2020-03-03T04:30:00Z'],
      ['out_for_delivery', 'Mumbai', '2020-03-04T04:30:00Z'],
      ['delivered', 'Mumbai', '2020-03-04T08:30:00Z'],
    ],
  },
  // B: late — delivered 20:00 UTC on the 6th = 01:30 IST on the 7th, after the ETA (5th). Delhi dwell 2 h.
  // Transit 06:30 2nd → 20:00 6th = 109.5 h. A delay in week 1.
  B: {
    route: ['Delhi', 'Mumbai', '2020-03-05'],
    events: [
      ['created', 'Delhi', '2020-03-02T04:30:00Z'],
      ['in_transit', 'Delhi', '2020-03-02T06:30:00Z'],
      ['delayed', 'Jaipur', '2020-03-04T04:30:00Z'],
      ['delivered', 'Mumbai', '2020-03-06T20:00:00Z'],
    ],
  },
  // C: no ETA (not in the on-time ratio). Pune dwell 10 h. Transit 14 h.
  C: {
    route: ['Pune', 'Chennai', null],
    events: [
      ['created', 'Pune', '2020-03-09T04:30:00Z'],
      ['in_transit', 'Pune', '2020-03-09T14:30:00Z'],
      ['delivered', 'Chennai', '2020-03-10T04:30:00Z'],
    ],
  },
  // D: not delivered; delayed at Pune after 24 h (dwell 24 h). A delay in week 2.
  D: {
    route: ['Pune', 'Chennai', null],
    events: [
      ['created', 'Pune', '2020-03-10T04:30:00Z'],
      ['delayed', 'Pune', '2020-03-11T04:30:00Z'],
    ],
  },
  // E: only created, in week 2 (active, not delayed).
  E: { route: ['Delhi', 'Pune', null], events: [['created', 'Delhi', '2020-03-12T04:30:00Z']] },
};

async function insertFixture(userId) {
  for (const { route, events } of Object.values(FIXTURE)) {
    const [origin, destination, eta] = route;
    const last = events.at(-1);
    const { rows } = await query(
      `INSERT INTO shipments (origin, destination, consignee, weight_kg, status, current_location,
                              expected_delivery_date, created_by)
       VALUES ($1, $2, 'Insights Fixture', 1, $3, $4, $5, $6) RETURNING id`,
      [origin, destination, last[0], last[1], eta, userId],
    );
    for (const [status, location, time] of events) {
      const remarks = status === 'delayed' ? 'Fixture delay' : null;
      await query(
        `INSERT INTO shipment_events (shipment_id, status, location, remarks, event_time, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [rows[0].id, status, location, remarks, time, userId],
      );
    }
  }
}

beforeAll(async () => {
  await seedHubs(pool);
  viewer = await createTestUser('viewer');
  operator = await createTestUser('operator');
  await insertFixture(operator.user.id);
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE created_by = $1', [operator.user.id]);
  await deleteTestUsers();
  await closePool();
});

const insights = (params, user = viewer) =>
  request(app).get('/api/insights').query(params).set('Authorization', user.authHeader);

describe('GET /api/insights (fixture, March 2020)', () => {
  let data;
  beforeAll(async () => {
    const res = await insights(PERIOD);
    expect(res.status).toBe(200);
    data = res.body.data;
  });

  it('echoes the period', () => {
    expect(data).toMatchObject(PERIOD);
  });

  it('on-time %: 1 of the 2 delivered shipments with an ETA (C has none)', () => {
    expect(data.onTime).toEqual({ delivered: 3, withEta: 2, onTime: 1, percent: 50 });
  });

  it('lane transit times: median and 90th percentile in hours, busiest lane first', () => {
    // Delhi→Mumbai: 46 and 109.5 h → median 77.75 (77.8), p90 = 46 + 0.9 × 63.5 = 103.15 (103.2).
    expect(data.lanes).toEqual([
      { origin: 'Delhi', destination: 'Mumbai', shipments: 2, medianHours: 77.8, p90Hours: 103.2 },
      { origin: 'Pune', destination: 'Chennai', shipments: 1, medianHours: 14, p90Hours: 14 },
    ]);
  });

  it('hub dwell: consecutive events at the same hub, longest median first', () => {
    // Pune: 10, 24 → 17. Delhi: 6, 2 → 4. Mumbai: 4 → 4 (tie: by name).
    expect(data.hubDwell).toEqual([
      { hub: 'Pune', stays: 2, medianHours: 17 },
      { hub: 'Delhi', stays: 2, medianHours: 4 },
      { hub: 'Mumbai', stays: 1, medianHours: 4 },
    ]);
  });

  it('weekly delay rate: shipments with a delay ÷ shipments with any event that week', () => {
    // Week 1: A, B active; B delayed → 50 %. Week 2: C, D, E active; D delayed → 33.3 %.
    expect(data.delayTrend).toEqual([
      { weekStart: '2020-03-02', active: 2, delayed: 1, percent: 50 },
      { weekStart: '2020-03-09', active: 3, delayed: 1, percent: 33.3 },
    ]);
  });
});

describe('GET /api/insights (period and errors)', () => {
  it('counts a delivery on the day it happened in IST: the 7th is outside a period ending on the 6th', async () => {
    const res = await insights({ from: '2020-03-02', to: '2020-03-06' });

    expect(res.body.data.onTime).toEqual({ delivered: 1, withEta: 1, onTime: 1, percent: 100 });
  });

  it('returns empty results, not errors, for a period without data', async () => {
    const res = await insights({ from: '2019-01-07', to: '2019-01-13' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      onTime: { delivered: 0, withEta: 0, onTime: 0, percent: null },
      lanes: [],
      hubDwell: [],
      delayTrend: [{ weekStart: '2019-01-07', active: 0, delayed: 0, percent: null }],
    });
  });

  it('defaults to the last 90 days', async () => {
    const res = await insights({});
    const { from, to } = res.body.data;

    expect(res.status).toBe(200);
    expect((new Date(to) - new Date(from)) / 86400000).toBe(89);
  });

  it.each([
    [{ from: '2020-03-10', to: '2020-03-01' }, 'from', 'From date must be on or before To date'],
    [{ from: '2020-01-01', to: '2021-06-01' }, 'to', 'The period can be at most 366 days'],
    [{ from: '2020-02-30' }, 'from', 'From date must be a valid date (YYYY-MM-DD)'],
    [{ range: '7d' }, '', 'Unrecognized key: "range"'],
  ])('rejects %o', async (params, field, message) => {
    const res = await insights(params);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].message).toBe(message);
    if (field) expect(res.body.error.details[0].field).toBe(field);
  });

  it('requires sign-in (401)', async () => {
    expect((await request(app).get('/api/insights')).status).toBe(401);
  });
});
