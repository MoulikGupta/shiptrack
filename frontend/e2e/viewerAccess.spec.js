// A-07 flow 2: a viewer can read but sees no create/event controls, and the API refuses a write (403).
import { expect, test } from '@playwright/test';
import { E2E_ADMIN, apiToken } from './helpers.js';

const VIEWER = {
  name: 'E2E Viewer',
  email: 'e2e-viewer@shiptrack.test',
  password: 'E2e-viewer-pass-1',
  role: 'viewer',
};
let shipmentId;

test.beforeAll(async ({ request }) => {
  const adminToken = await apiToken(request, E2E_ADMIN);
  const auth = { Authorization: `Bearer ${adminToken}` };
  const user = await request.post('/api/users', { headers: auth, data: VIEWER });
  expect([201, 409]).toContain(user.status()); // 409: left over from an interrupted run
  const shipment = await request.post('/api/shipments', {
    headers: auth,
    data: { origin: 'Pune', destination: 'Chennai', consignee: 'E2E Viewer Check', weightKg: 3 },
  });
  shipmentId = (await shipment.json()).data.id;
});

test('a viewer sees no write controls and the API refuses a write with 403', async ({ page, request }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(VIEWER.email);
  await page.getByLabel('Password').fill(VIEWER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Network overview' })).toBeVisible();

  await page.goto(`/shipments/${shipmentId}`);
  await expect(page.getByText('E2E Viewer Check').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'New shipment' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Import CSV' })).toHaveCount(0);
  await expect(page.getByRole('form', { name: 'Add tracking event' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Users' })).toHaveCount(0);

  // The server enforces it too, whatever the page shows.
  const viewerToken = await apiToken(request, VIEWER);
  const res = await request.post(`/api/shipments/${shipmentId}/events`, {
    headers: { Authorization: `Bearer ${viewerToken}` },
    data: { status: 'in_transit', location: 'Pune' },
  });
  expect(res.status()).toBe(403);
});
