// Load test for the shipment list (ADVANCED_TRACK A-08). Run with k6, not Node:
//   k6 run -e BASE_URL=http://localhost:4000/api -e EMAIL=... -e PASSWORD=... scripts/loadtest.js
// 20 virtual users for 2 minutes, each acting like a person browsing the list: a page, a filter, a
// search or a sort, then a 1-second pause. Target (A-08): 95 % of requests answered within 500 ms.
// Run it from your own machine against a database with ~10,000 shipments, never against production
// data, and mind cloud data-transfer and CPU-credit costs when the API runs on AWS.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000/api';
const PAGE_SIZE = 20;
const STATUSES = ['created', 'in_transit', 'out_for_delivery', 'delivered', 'delayed'];
const SORTS = ['createdAt', 'shipmentNo', 'consignee', 'status', 'expectedDeliveryDate'];
const SEARCHES = ['SHP-1', 'Logistics', 'Traders', 'Pune', 'a'];

export const options = {
  scenarios: {
    browse_list: { executor: 'constant-vus', vus: 20, duration: '2m' },
  },
  thresholds: {
    http_req_duration: ['p(95)<500'], // the A-08 target
    // The same target per kind of list action, so the summary shows which one is slowest.
    'http_req_duration{action:page}': ['p(95)<500'],
    'http_req_duration{action:status}': ['p(95)<500'],
    'http_req_duration{action:search}': ['p(95)<500'],
    'http_req_duration{action:sort}': ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Signs in once for all virtual users. The access token lasts 15 minutes, longer than the test.
export function setup() {
  if (!__ENV.EMAIL || !__ENV.PASSWORD) fail('Set EMAIL and PASSWORD with -e (never put them in this file)');
  const res = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }), {
    headers: { 'Content-Type': 'application/json' },
  });
  if (res.status !== 200) fail(`Sign-in failed with ${res.status}`);
  return { token: res.json('data.token') };
}

// One "user action" on the list; the tag names it in the summary.
function listQuery() {
  const page = 1 + Math.floor(Math.random() * 50);
  switch (Math.floor(Math.random() * 4)) {
    case 0:
      return { name: 'page', query: `page=${page}&pageSize=${PAGE_SIZE}` };
    case 1:
      return { name: 'status', query: `status=${pick(STATUSES)}&page=1&pageSize=${PAGE_SIZE}` };
    case 2:
      return { name: 'search', query: `q=${encodeURIComponent(pick(SEARCHES))}&page=1&pageSize=${PAGE_SIZE}` };
    default:
      return { name: 'sort', query: `sortBy=${pick(SORTS)}&sortDir=desc&page=${page}&pageSize=${PAGE_SIZE}` };
  }
}

export default function browse({ token }) {
  const { name, query } = listQuery();
  const res = http.get(`${BASE_URL}/shipments?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
    tags: { action: name },
  });
  check(res, {
    'status is 200': (r) => r.status === 200,
    'has a page of rows': (r) => Array.isArray(r.json('data')),
  });
  sleep(1);
}
