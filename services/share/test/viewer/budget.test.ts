import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

// A page that opens a link should stay light: it is what the reader waits for. These are ceilings, not goals; a
// change that goes over one says so here and the decision is made in the open (like the app's budget, D-062).
const BUDGET_GZIP = { js: 75 * 1024, css: 8 * 1024, html: 1024 };

const dir = resolve(__dirname, '../../public');
const read = (extension: string) => {
  const name = readdirSync(dir).find((file) => file.endsWith(extension));
  if (name === undefined) throw new Error(`no ${extension} in public/ (run the build)`);
  return gzipSync(readFileSync(resolve(dir, name)), { level: 9 }).length;
};

describe('the size of the viewer', () => {
  it.each([
    ['js', '.js'],
    ['css', '.css'],
    ['html', '.html'],
  ] as const)('keeps the %s under its budget', (kind, extension) => {
    expect(read(extension)).toBeLessThanOrEqual(BUDGET_GZIP[kind]);
  });

  it('has exactly one script and one stylesheet, fingerprinted', () => {
    const files = readdirSync(dir).sort();
    expect(files.filter((file) => /^viewer\.[0-9a-f]{12}\.js$/.test(file))).toHaveLength(1);
    expect(files.filter((file) => /^viewer\.[0-9a-f]{12}\.css$/.test(file))).toHaveLength(1);
    expect(files).toContain('viewer.html');
    expect(files).toHaveLength(3);
  });
});
