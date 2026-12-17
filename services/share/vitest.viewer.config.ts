import { defineConfig } from 'vitest/config';

// The viewer's tests run in a simulated browser.
export default defineConfig({
  test: { environment: 'jsdom', include: ['test/viewer/**/*.test.ts'] },
});
