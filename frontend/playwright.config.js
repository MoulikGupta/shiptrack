// Browser tests (ADVANCED_TRACK A-07): the real app in a real Chrome, against the real API and the
// *_test database. Playwright starts both servers on their own ports (4100 and 5180), so a running
// dev server (4000/5173, development database) is never used by mistake.
import { defineConfig } from '@playwright/test';

const API_PORT = 4100;
const WEB_PORT = 5180;
const databaseUrl = process.env.E2E_DATABASE_URL ?? 'postgres://shiptrack@localhost:5432/shiptrack_test';

export const E2E_ADMIN = { name: 'E2E Admin', email: 'e2e-admin@shiptrack.test', password: 'E2e-admin-pass-1' };

// Settings for the API process only. The JWT secret is a fixed test value, not a real secret.
const apiEnv = {
  NODE_ENV: 'development',
  PORT: String(API_PORT),
  LOG_LEVEL: 'warn',
  DATABASE_URL: databaseUrl,
  JWT_SECRET: 'e2e-only-jwt-secret-not-used-anywhere-else-000',
  BCRYPT_COST: '4',
  UPLOAD_DIR: 'test-results/e2e-uploads',
  SEED_ADMIN_NAME: E2E_ADMIN.name,
  SEED_ADMIN_EMAIL: E2E_ADMIN.email,
  SEED_ADMIN_PASSWORD: E2E_ADMIN.password,
};

export default defineConfig({
  testDir: './e2e',
  // The flows share one database, so they run one after the other.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  globalTeardown: './e2e/globalTeardown.js',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // The Chrome already installed (also on GitHub's Ubuntu runners), so no browser download.
    channel: 'chrome',
    // Kept only when a test fails, for the CI artefact.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      // Migrate, remove the last run's data, seed hubs + the e2e admin, then serve.
      command: 'npm run migrate && node scripts/e2eReset.js && npm run db:seed && node src/server.js',
      cwd: '../backend',
      env: apiEnv,
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});

export { apiEnv };
