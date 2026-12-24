// A-15: an admin creates an API key in the app, a partner system posts an event with it, the timeline
// credits the key, and after revoking it the key is refused.
import { expect, test } from '@playwright/test';
import { E2E_ADMIN, apiToken, signIn } from './helpers.js';

const KEY_NAME = `E2E Carrier ${Date.now()}`;

test('admin creates a partner key that can post events until it is revoked', async ({ page, request }) => {
  // A shipment for the partner to update, created through the API as the admin.
  const token = await apiToken(request, E2E_ADMIN);
  const created = await request.post('/api/shipments', {
    headers: { Authorization: `Bearer ${token}` },
    data: { origin: 'Delhi', destination: 'Mumbai', consignee: 'E2E Partner Co', weightKg: 3 },
  });
  const shipment = (await created.json()).data;

  await signIn(page, E2E_ADMIN);
  await page.getByRole('link', { name: 'API keys' }).click();
  await page.getByRole('button', { name: 'New API key' }).click();
  const dialog = page.getByRole('dialog', { name: 'New API key' });
  await dialog.getByLabel('Name').fill(KEY_NAME);
  await dialog.getByRole('checkbox', { name: /Add tracking events/ }).check();
  await dialog.getByRole('button', { name: 'Create key' }).click();
  const shown = page.getByRole('dialog', { name: 'Copy your new API key' });
  const key = await shown.getByLabel('API key').inputValue();
  expect(key).toMatch(/^stk_[0-9a-f]{8}_/);
  await shown.getByRole('button', { name: 'Done' }).click();

  // The partner's system: no browser, no person, just the key.
  const posted = await request.post(`/api/partner/shipments/${shipment.id}/events`, {
    headers: { 'X-API-Key': key },
    data: { status: 'in_transit', location: 'Jaipur' },
  });
  expect(posted.status()).toBe(201);

  await page.goto(`/shipments/${shipment.id}`);
  await expect(page.getByText(`via API key ${KEY_NAME}`)).toBeVisible();

  // Revoke: the next call with the key is refused.
  await page.goto('/partner-keys'); // a full load of the page, as a bookmark would do
  await page.getByRole('button', { name: `Revoke ${KEY_NAME}` }).click();
  await page.getByRole('dialog', { name: 'Revoke API key?' }).getByRole('button', { name: 'Revoke key' }).click();
  await expect(page.getByText(`${KEY_NAME} revoked`)).toBeVisible();
  const refused = await request.get(`/api/partner/shipments/${shipment.id}`, { headers: { 'X-API-Key': key } });
  expect(refused.status()).toBe(401);
});
