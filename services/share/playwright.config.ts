import { defineConfig, devices } from '@playwright/test';

// Browser tests of the viewer (Phase 12E, D-081 Q3): a real encrypted link opened in Chromium and in WebKit (the
// engine of Safari). They run against the Worker in `wrangler dev` (local R2, nothing leaves this machine), so no
// secret and no deployed service is needed. `pnpm test:e2e` builds the viewer first.
const PORT = 8799;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: `pnpm build && wrangler dev --port ${PORT} --ip 127.0.0.1 --persist-to .wrangler/e2e-state`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
