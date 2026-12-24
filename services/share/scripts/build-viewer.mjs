// Builds the viewer into `public/`, which the Worker serves as static assets (D-078). `public/` is not checked in.
//
// The script, the styles and the icons get a fingerprint of their content in their names (`viewer.<12 hex>.js`), and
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

/** One bundle, in memory. */
async function bundle(entry, define = {}) {
  const built = await build({
    entryPoints: [`${root}viewer/${entry}`],
    write: false,
    outfile: 'viewer.js',
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    legalComments: 'none',
    logLevel: 'warning',
    define,
  });
  return built.outputFiles[0].contents;
}

// The highlighter (highlight.js and its languages) is a file of its own, fetched only for a doc that has code with a
// language. The page's script is told its name, which is why it is built first.
const highlighter = await bundle('highlight.ts');
const highlighterName = `viewer.${fingerprint(highlighter)}.js`;
writeFileSync(`${out}/${highlighterName}`, highlighter);
const script = await bundle('main.ts', {
  __HIGHLIGHT_URL__: JSON.stringify(`/${highlighterName}`),
});
const styles = readFileSync(`${root}viewer/viewer.css`);

const scriptName = `viewer.${fingerprint(script)}.js`;
const stylesName = `viewer.${fingerprint(styles)}.css`;
writeFileSync(`${out}/${scriptName}`, script);
writeFileSync(`${out}/${stylesName}`, styles);

// What viewer.html asks for, and the file that answers it.
const names = { '/viewer.css': stylesName, '/viewer.js': scriptName };
// The icons are made by apps/desktop/branding/make_favicon.py.
for (const icon of ['icon', 'touch-icon']) {
  const bytes = readFileSync(`${root}viewer/${icon}.png`);
  const name = `${icon}.${fingerprint(bytes)}.png`;
  writeFileSync(`${out}/${name}`, bytes);
  names[`/${icon}.png`] = name;
}

let page = readFileSync(`${root}viewer/viewer.html`, 'utf8');
for (const [asked, name] of Object.entries(names)) {
  if (!page.includes(`"${asked}"`)) throw new Error(`viewer.html does not mention ${asked}`);
  page = page.replace(`"${asked}"`, `"/${name}"`);
}
writeFileSync(`${out}/viewer.html`, page);
console.log(`viewer built into public/ (${scriptName}, ${highlighterName}, ${stylesName})`);
