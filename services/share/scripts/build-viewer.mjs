// Builds the viewer into `public/`, which the Worker serves as static assets (D-078). `public/` is not checked in.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}public`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [`${root}viewer/main.ts`],
  outfile: `${out}/viewer.js`,
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  legalComments: 'none',
  logLevel: 'warning',
});
copyFileSync(`${root}viewer/viewer.html`, `${out}/viewer.html`);
copyFileSync(`${root}viewer/viewer.css`, `${out}/viewer.css`);
console.log('viewer built into public/');
