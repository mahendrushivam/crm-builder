import { defineConfig, devices } from '@playwright/test';
import { API_PORT, MAILPIT_URL, SINK_PORT, WEB_PORT } from './support/env';

/**
 * End-to-end tests (docs/roadmap/README.md, M6): the golden paths against the real server, client,
 * Postgres and an email inbox. Everything runs on its own ports and database, so it never touches
 * your dev data:
 *   - API on :4100 with database `crm_builder_e2e` (recreated and migrated on every run)
 *   - client (Vite) on :5180, proxying /api to :4100
 *   - email: Mailpit when MAILPIT_URL is set (CI), otherwise a tiny Mailpit-compatible sink on :8026
 */

const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://crm:crm_password@localhost:5432/crm_builder_e2e';

const serverEnv = {
  DATABASE_URL,
  JWT_SECRET: 'e2e-secret',
  PORT: String(API_PORT),
  UPLOAD_DIR: './uploads-e2e',
  CLIENT_ORIGIN: `http://localhost:${WEB_PORT}`,
  APP_BASE_URL: `http://localhost:${WEB_PORT}`,
  MAIL_TRANSPORT: 'mailpit',
  MAILPIT_URL,
  MAIL_FROM: 'no-reply@crmbuilder.test',
};

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Local runs can point at an already-installed Chromium (e.g. a sandbox without downloads).
    launchOptions: process.env.PW_CHROMIUM_PATH
      ? { executablePath: process.env.PW_CHROMIUM_PATH }
      : {},
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    // The core reading flow also runs at phone width (390px).
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
      grep: /@mobile/,
    },
  ],
  webServer: [
    ...(process.env.MAILPIT_URL
      ? []
      : [
          {
            command: `node scripts/mail-sink.mjs ${SINK_PORT}`,
            url: `${MAILPIT_URL}/api/v1/messages`,
            reuseExistingServer: false,
          },
        ]),
    {
      // Fresh database, all migrations, then the API (tsx: no build step needed).
      command: 'node scripts/prepare-db.mjs && cd ../server && npx tsx src/index.ts',
      // Answers 401 once the server is up (Playwright treats 2xx-403 as ready).
      url: `http://localhost:${API_PORT}/api/auth/me`,
      env: serverEnv,
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: `cd ../client && npx vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { VITE_API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
