// A-16: an admin plans a route Delhi → Jaipur → Mumbai, an event at Jaipur moves the progress on,
// and the planned stops show in the Details tab.
import { expect, test } from '@playwright/test';
import { E2E_ADMIN, signIn } from './helpers.js';

const CONSIGNEE = `E2E Route ${Date.now()}`;

test('admin plans a route and the progress follows the events', async ({ page }) => {
  await signIn(page, E2E_ADMIN);
  await page.getByRole('link', { name: 'Shipments' }).click();
  await page.getByRole('button', { name: 'New shipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New shipment' });
  await dialog.getByLabel('Origin').selectOption('Delhi');
  await dialog.getByLabel('Destination').selectOption('Mumbai');
  await dialog.getByLabel('Consignee').fill(CONSIGNEE);
  await dialog.getByLabel('Weight (kg)').fill('4');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/shipments\/\d+/);

  // Plan: the form starts with origin and destination; add Jaipur in between.
  await page.getByRole('tab', { name: 'Details' }).click();
  await page.getByRole('button', { name: 'Plan route' }).click();
  const form = page.getByRole('form', { name: 'Plan route' });
  await form.getByRole('button', { name: 'Add stop' }).click();
  await form.getByLabel('Stop 2 hub').selectOption('Jaipur');
  await form.getByRole('button', { name: 'Save route' }).click();
  await expect(page.getByText('Route saved')).toBeVisible();
  await expect(page.getByText(/^Stop 1 of 3: Delhi · Predicted arrival/)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Planned route' }).getByRole('row')).toHaveCount(4);

  // An event at the next planned hub moves the progress on.
  await page.getByRole('tab', { name: 'Timeline' }).click();
  const eventForm = page.getByRole('form', { name: 'Add tracking event' });
  await eventForm.getByLabel('Status').selectOption({ label: 'In transit' });
  await eventForm.getByLabel('Location').selectOption('Jaipur');
  await eventForm.getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByText(/^Stop 2 of 3: Jaipur · Predicted arrival/)).toBeVisible();
  await expect(page.locator('.route-progress__stop--done')).toHaveCount(2);
  // The live update for this change reloads the panel once (A-10); wait until it has settled.
  await page.waitForTimeout(1000);
  await expect(page.locator('.route-progress__stop--done')).toHaveCount(2);
  await page.locator('.detail').screenshot({ path: 'test-results/planned-route.png' });
});
