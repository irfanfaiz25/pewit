// Checks the licenses of the JavaScript that ships in the app (`pnpm licenses list --prod`).
// Run by the audit workflow; `node scripts/check-licenses.mjs` runs it by hand.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Licenses that ask nothing of Pewit beyond keeping a notice (or, for MPL, about their own files). */
export const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MPL-2.0',
  'PSF-2.0',
  'Unlicense',
]);

/** Splits a license expression such as "(MPL-2.0 OR Apache-2.0)" into its alternatives. */
export function alternatives(expression) {
  return expression
    .replace(/[()]/g, ' ')
    .split(/\s+OR\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The packages whose license is not acceptable. An "A OR B" license is fine when one choice is
 * allowed; "A AND B" needs both, so a name outside the list in any part fails it.
 */
export function unacceptable(byLicense, allowed = ALLOWED) {
  const bad = [];
  for (const [expression, packages] of Object.entries(byLicense)) {
    const ok = alternatives(expression).some((choice) =>
      choice.split(/\s+AND\s+/).every((name) => allowed.has(name.trim())),
    );
    if (!ok) bad.push(...packages.map((pkg) => `${pkg.name} (${expression})`));
  }
  return bad.sort();
}

function main() {
  const output = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const bad = unacceptable(JSON.parse(output));
  if (bad.length > 0) {
    console.error('These packages have a license that is not on the allowed list:');
    for (const line of bad) console.error(`  ${line}`);
    process.exit(1);
  }
  console.log('All licenses of the shipped JavaScript are on the allowed list.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
