import { expect } from '@playwright/test';
import { E2E_ADMIN } from '../playwright.config.js';

export { E2E_ADMIN };

/** Signs in through the real login form and waits for the dashboard. */
export async function signIn(page, { email, password }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Network overview' })).toBeVisible();
}

/** Token for API calls made by the test itself (not through the page). */
export async function apiToken(request, { email, password }) {
  const res = await request.post('/api/auth/login', { data: { email, password } });
  expect(res.status()).toBe(200);
  return (await res.json()).data.token;
}

/** The number on a dashboard KPI tile, e.g. kpi(page, 'Delivered'). */
export async function kpi(page, label) {
  const tile = page.locator('.kpi-overlay__item').filter({ hasText: label });
  return Number((await tile.locator('.kpi-overlay__value').textContent()).replace(/\D/g, ''));
}
