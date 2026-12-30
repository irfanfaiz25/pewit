import process from 'node:process';
import { defineConfig, devices } from '@playwright/test';

// The parts of the app's own page that jsdom cannot tell anything about: what is typed, where the cursor is, and how large
// things are (21A). They run on a small page of their own (`e2e/page`), in WebKit, the engine the app has on a Mac.
const PORT = 1435;

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }],
  webServer: {
    command: `pnpm exec vite --config e2e/vite.config.ts --port ${PORT} --strictPort`,
    cwd: '..',
    url: `http://localhost:${PORT}/e2e/page/index.html`,
    reuseExistingServer: !process.env['CI'],
    timeout: 60_000,
  },
});
