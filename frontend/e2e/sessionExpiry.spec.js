// A-07 flow 3, updated for A-11: the access token (15 min) lives in memory and is renewed from the
// httpOnly refresh cookie. An expired access token is renewed without the user noticing; when the
// session itself is over, the next request sends the user to sign in and back afterwards.
import { expect, test } from '@playwright/test';
import { E2E_ADMIN, signIn } from './helpers.js';

const SHIPMENT_LIST = '**/api/shipments?**';

/** Makes the next shipment-list request carry a broken access token, as an expired one would be. */
async function expireAccessTokenOnce(page) {
  await page.route(
    SHIPMENT_LIST,
    (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: 'Bearer expired.token.value' } }),
    { times: 1 },
  );
}

test('the refresh cookie is httpOnly and a page reload keeps the user signed in', async ({ page }) => {
  await signIn(page, E2E_ADMIN);
  const cookie = (await page.context().cookies()).find((c) => c.name === 'shiptrack_refresh');
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/api/auth' });
  expect(await page.evaluate(() => document.cookie)).not.toContain('shiptrack_refresh');
  expect(await page.evaluate(() => localStorage.getItem('shiptrack.token'))).toBeNull();

  await page.reload();

  await expect(page.getByRole('heading', { name: 'Network overview' })).toBeVisible();
});

test('an expired access token is renewed without leaving the page', async ({ page }) => {
  await signIn(page, E2E_ADMIN);
  await expireAccessTokenOnce(page);
  const renewed = page.waitForResponse((res) => res.url().endsWith('/api/auth/refresh') && res.status() === 200);

  await page.getByRole('link', { name: 'Shipments' }).click();

  await renewed;
  await expect(page).toHaveURL(/\/shipments$/);
  await expect(page.getByRole('heading', { name: 'Shipments' })).toBeVisible();
});

test('a session that has ended redirects to sign-in and returns to the page afterwards', async ({ page }) => {
  await signIn(page, E2E_ADMIN);
  // Signed out elsewhere / cookie gone: renewing will fail.
  await page.context().clearCookies();
  await expireAccessTokenOnce(page);

  await page.getByRole('link', { name: 'Shipments' }).click();

  await expect(page).toHaveURL(/\/login\?next=%2Fshipments$/);
  await expect(page.getByText('Session expired, please sign in again')).toBeVisible();

  await page.getByLabel('Email').fill(E2E_ADMIN.email);
  await page.getByLabel('Password').fill(E2E_ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/shipments$/);
});
