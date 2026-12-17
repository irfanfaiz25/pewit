import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// The Worker's tests run inside the Workers runtime (Miniflare) with a simulated R2 bucket and rate limiter.
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.toml' } })],
  test: { include: ['test/worker/**/*.test.ts'] },
});
