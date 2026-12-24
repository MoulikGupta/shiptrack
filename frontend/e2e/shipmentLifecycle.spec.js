// A-07 flow 1: an admin signs in, creates a shipment, moves it through to delivered, and the
// dashboard counts change. Also checks the public tracking link (A-05) in a fresh, signed-out browser,
// and proof of delivery (A-12): the recipient shows inside the app but never on the public page.
import { expect, test } from '@playwright/test';
import { E2E_ADMIN, kpi, signIn } from './helpers.js';

const CONSIGNEE = `E2E Lifecycle ${Date.now()}`;
const RECIPIENT = 'Meera Iyer';

async function addEvent(page, status, location, recipientName) {
  const form = page.getByRole('form', { name: 'Add tracking event' });
  await form.getByLabel('Status').selectOption({ label: status });
  await form.getByLabel('Location').selectOption(location);
  if (recipientName) await form.getByLabel('Received by').fill(recipientName);
  await form.getByRole('button', { name: 'Add event' }).click();
  await expect(page.locator('.detail').getByText(status, { exact: true }).first()).toBeVisible();
}

test('admin creates a shipment, delivers it, and the dashboard counts change', async ({ page, browser }) => {
  await signIn(page, E2E_ADMIN);
  const totalBefore = await kpi(page, 'Total');
  const deliveredBefore = await kpi(page, 'Delivered');

  // Create
  await page.getByRole('link', { name: 'Shipments' }).click();
  await page.getByRole('button', { name: 'New shipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New shipment' });
  await dialog.getByLabel('Origin').selectOption('Delhi');
  await dialog.getByLabel('Destination').selectOption('Mumbai');
  await dialog.getByLabel('Consignee').fill(CONSIGNEE);
  await dialog.getByLabel('Weight (kg)').fill('12.5');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const toast = page.getByText(/^Shipment SHP-\d+ created$/);
  await expect(toast).toBeVisible();
  const shipmentNo = (await toast.textContent()).match(/SHP-\d+/)[0];
  await expect(page).toHaveURL(/\/shipments\/\d+/);

  // Move it through to delivered
  await addEvent(page, 'In transit', 'Jaipur');
  await addEvent(page, 'Out for delivery', 'Mumbai');
  await addEvent(page, 'Delivered', 'Mumbai', RECIPIENT);
  await expect(page.getByText('Delivered. No more events can be added.')).toBeVisible();
  await expect(page.getByText(`received by ${RECIPIENT}`)).toBeVisible();

  // The public tracking page works without signing in (a new browser context has no token).
  await page.getByRole('tab', { name: 'Details' }).click();
  const code = (await page.locator('.detail code').first().textContent()).trim();
  const guest = await browser.newContext();
  const publicPage = await guest.newPage();
  await publicPage.goto(`/t/${code}`);
  await expect(publicPage.getByRole('heading', { name: shipmentNo })).toBeVisible();
  await expect(publicPage.getByText('Delhi to Mumbai')).toBeVisible();
  await expect(publicPage.getByText('Proof of delivery recorded')).toBeVisible();
  await expect(publicPage.getByText(CONSIGNEE)).toHaveCount(0); // private details stay private
  await expect(publicPage.getByText(RECIPIENT)).toHaveCount(0);
  await guest.close();

  // The dashboard reflects it
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect.poll(() => kpi(page, 'Total')).toBe(totalBefore + 1);
  await expect.poll(() => kpi(page, 'Delivered')).toBe(deliveredBefore + 1);
});
