import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

const API_PORT = 3100;
const WEB_PORT = 5180;
const isCI = Boolean(process.env.CI);
const E2E_JWT_SECRET = process.env.E2E_JWT_SECRET ?? randomBytes(32).toString('hex');

/**
 * E2E tests (e2e/) against the real React client and Express API. Both servers are started
 * here on their own ports, so a dev server you have running is never reused: the API uses a
 * throwaway in-memory MongoDB (src/scripts/e2e-server.ts), and your .env database is untouched.
 */
export default defineConfig({
  testDir: './e2e',
  // One shared backend: run scenarios one at a time so browsers never race for the same slot.
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // Fixed timezone and locale, so "tomorrow at 10:00 AM" means the same instant everywhere.
    timezoneId: 'UTC',
    locale: 'en-US',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    {
      command: 'npm run e2e:api',
      url: `http://localhost:${API_PORT}/api/v1/health`,
      // A per-run random secret; the dev login issues the tokens the client signs in with.
      env: { E2E_API_PORT: String(API_PORT), JWT_SECRET: E2E_JWT_SECRET, AUTH_DEV_LOGIN: 'true' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --port ${WEB_PORT} --strictPort`,
      cwd: 'client',
      url: `http://localhost:${WEB_PORT}`,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
