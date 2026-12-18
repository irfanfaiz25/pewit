// Builds the viewer into `public/`, which the Worker serves as static assets (D-078). `public/` is not checked in.
//
// The script and the styles get a fingerprint of their content in their names (`viewer.<12 hex>.js`), and
// `viewer.html` points at those names. A name never changes its content, so the Worker can let browsers keep the
// files for a year, while the page itself is never cached: a deploy is seen at once, not five minutes later.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}public`;

const fingerprint = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const built = await build({
  entryPoints: [`${root}viewer/main.ts`],
  write: false,
  outfile: 'viewer.js',
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  legalComments: 'none',
  logLevel: 'warning',
});
const script = built.outputFiles[0].contents;
const styles = readFileSync(`${root}viewer/viewer.css`);

const scriptName = `viewer.${fingerprint(script)}.js`;
const stylesName = `viewer.${fingerprint(styles)}.css`;
writeFileSync(`${out}/${scriptName}`, script);
writeFileSync(`${out}/${stylesName}`, styles);

const page = readFileSync(`${root}viewer/viewer.html`, 'utf8')
  .replace('/viewer.css', `/${stylesName}`)
  .replace('/viewer.js', `/${scriptName}`);
if (!page.includes(scriptName) || !page.includes(stylesName)) {
  throw new Error('viewer.html does not mention /viewer.js and /viewer.css');
}
writeFileSync(`${out}/viewer.html`, page);
console.log(`viewer built into public/ (${scriptName}, ${stylesName})`);
