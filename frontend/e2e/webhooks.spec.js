// A-14: an admin adds a webhook endpoint, a shipment change is queued for it in the outbox, and the
// worker in the API process tries to deliver it. The host is under .example, a name that never resolves,
// so the attempt fails at DNS and is retried later: nothing leaves this machine.
import { expect, test } from '@playwright/test';
import { E2E_ADMIN, apiToken, signIn } from './helpers.js';

const HOOK_URL = `https://e2e-${Date.now()}.partner.example/shiptrack`;

test('admin adds a webhook endpoint and sees the worker try a delivery', async ({ page, request }) => {
  await signIn(page, E2E_ADMIN);
  await page.getByRole('link', { name: 'Webhooks' }).click();
  await page.getByRole('button', { name: 'Add endpoint' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add webhook endpoint' });
  await dialog.getByLabel('URL').fill(HOOK_URL);
  await dialog.getByRole('checkbox', { name: /Shipment created/ }).check();
  await dialog.getByRole('button', { name: 'Add endpoint' }).click();
  const shown = page.getByRole('dialog', { name: 'Copy the signing secret' });
  await expect(shown.getByLabel('Signing secret')).toHaveValue(/^whsec_/);
  await shown.getByRole('button', { name: 'Done' }).click();

  // A business change after the endpoint exists: queued in the same transaction.
  const token = await apiToken(request, E2E_ADMIN);
  const created = await request.post('/api/shipments', {
    headers: { Authorization: `Bearer ${token}` },
    data: { origin: 'Delhi', destination: 'Mumbai', consignee: 'E2E Webhook Co', weightKg: 1 },
  });
  expect(created.status()).toBe(201);

  await page.getByRole('button', { name: `Deliveries to ${HOOK_URL}` }).click();
  const deliveries = page.getByRole('table', { name: `Deliveries to ${HOOK_URL}` });
  // The worker polls every 5 s; refresh until its first attempt is recorded.
  await expect(async () => {
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(deliveries.getByRole('row').nth(1)).toContainText('ENOTFOUND', { timeout: 1000 });
  }).toPass({ timeout: 20000 });
  const row = deliveries.getByRole('row').nth(1);
  await expect(row).toContainText('shipment.created');
  await expect(row).toContainText('Queued'); // retried later with back-off
  await expect(row).toContainText('Next try');

  // Clean up: deleting the endpoint drops its queue.
  await page.getByRole('button', { name: `Delete ${HOOK_URL}` }).click();
  await page.getByRole('button', { name: 'Delete endpoint' }).click();
  await expect(page.getByText('Endpoint deleted')).toBeVisible();
});
