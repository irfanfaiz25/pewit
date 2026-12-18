import { fileURLToPath } from 'node:url';
import process from 'node:process';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // The shared page's own render code, for the preview before sharing (13G, D-093): one code path for both.
      '@viewer': fileURLToPath(new URL('../../services/share/viewer', import.meta.url)),
    },
  },

  // Tauri-specific options, applied in `tauri dev` and `tauri build`.
  clearScreen: false, // keep Rust errors visible
  server: {
    port: 1420,
    strictPort: true, // Tauri expects a fixed port
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    target: 'safari16', // oldest WebKit we support on macOS 14
    sourcemap: false,
  },

  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs'],
  },
});
