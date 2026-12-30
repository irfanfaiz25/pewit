import { mergeConfig } from 'vitest/config';
import app from '../vite.config.ts';

// The app's own setup with a cache of its own, so these tests run next to `pnpm dev` and neither disturbs the other.
export default mergeConfig(app, { cacheDir: 'node_modules/.vite-e2e' });
