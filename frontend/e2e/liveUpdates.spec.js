// A-10 acceptance: an event added in one browser appears in another within 2 s without a refresh.
// Two separate browser contexts = two people on two computers.
import { expect, test } from '@playwright/test';
import { E2E_ADMIN, apiToken, signIn } from './helpers.js';

const OPERATOR = {
  name: 'E2E Live Operator',
  email: 'e2e-live-operator@shiptrack.test',
  password: 'E2e-live-pass-1',
  role: 'operator',
};
let shipment;

test.beforeAll(async ({ request }) => {
  const auth = { Authorization: `Bearer ${await apiToken(request, E2E_ADMIN)}` };
  const user = await request.post('/api/users', { headers: auth, data: OPERATOR });
  expect([201, 409]).toContain(user.status()); // 409: left over from an interrupted run
  const created = await request.post('/api/shipments', {
    headers: auth,
    data: { origin: 'Delhi', destination: 'Mumbai', consignee: 'E2E Live Check', weightKg: 4 },
  });
  shipment = (await created.json()).data;
});

test('an event added in one browser shows up in another within 2 seconds', async ({ browser, page }) => {
  // Browser 1: the admin watches the shipment.
  await signIn(page, E2E_ADMIN);
  const streamOpen = page.waitForResponse((res) => res.url().includes('/api/stream?ticket=') && res.status() === 200);
  await page.goto(`/shipments/${shipment.id}`);
  await streamOpen;
  const timeline = page.getByRole('list', { name: 'Tracking history' });
  await expect(timeline.getByRole('listitem')).toHaveCount(1);

  // Browser 2: the operator adds an event.
  const other = await browser.newContext();
  const operatorPage = await other.newPage();
  await signIn(operatorPage, OPERATOR);
  await operatorPage.goto(`/shipments/${shipment.id}`);
  const form = operatorPage.getByRole('form', { name: 'Add tracking event' });
  await form.getByLabel('Location').selectOption('Jaipur');
  await form.getByRole('button', { name: 'Add event' }).click();
  await expect(operatorPage.getByText(`Event added to ${shipment.shipmentNo}`)).toBeVisible();

  // Browser 1 follows without a reload: new timeline entry and a toast naming who did it.
  await expect(timeline.getByRole('listitem')).toHaveCount(2, { timeout: 2000 });
  await expect(page.getByText(`${shipment.shipmentNo} is now In transit (${OPERATOR.name})`)).toBeVisible();
  await other.close();
});
