import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

// A page that opens a link should stay light: it is what the reader waits for. These are ceilings, not goals; a
// change that goes over one says so here and the decision is made in the open (like the app's budget, D-062).
// `highlighter` is fetched only by a doc that has code with a language, after the page is shown (D-084).
const BUDGET_GZIP = { js: 75 * 1024, highlighter: 60 * 1024, css: 8 * 1024, html: 1024 };
/** A PNG is compressed already. The tab's icon is fetched on each first visit, the other only by iOS. */
const BUDGET_ICON = { icon: 4 * 1024, 'touch-icon': 40 * 1024 };

const dir = resolve(__dirname, '../../public');
const files = () => readdirSync(dir).sort();
const gzipped = (name: string) => gzipSync(readFileSync(resolve(dir, name)), { level: 9 }).length;
const text = (name: string) => readFileSync(resolve(dir, name), 'utf8');

/** The script the page names, and the other script (the highlighter) that the page's script names. */
function scripts(): { page: string; highlighter: string } {
  const all = files().filter((file) => /^viewer\.[0-9a-f]{12}\.js$/.test(file));
  const page = all.find((file) => text('viewer.html').includes(file));
  const highlighter = all.find((file) => file !== page);
  if (page === undefined || highlighter === undefined)
    throw new Error('scripts missing (run the build)');
  return { page, highlighter };
}

describe('the size of the viewer', () => {
  it('keeps the first load under its budget', () => {
    expect(gzipped(scripts().page)).toBeLessThanOrEqual(BUDGET_GZIP.js);
    expect(gzipped(files().find((file) => file.endsWith('.css')) ?? '')).toBeLessThanOrEqual(
      BUDGET_GZIP.css,
    );
    expect(gzipped('viewer.html')).toBeLessThanOrEqual(BUDGET_GZIP.html);
  });

  it('keeps the highlighter, which loads later, under its budget', () => {
    expect(gzipped(scripts().highlighter)).toBeLessThanOrEqual(BUDGET_GZIP.highlighter);
  });

  it('keeps highlight.js out of the first load, and names the highlighter only in the page script', () => {
    const { page, highlighter } = scripts();
    expect(text(page)).not.toMatch(/hljs|registerLanguage/);
    expect(text(page)).toContain(`/${highlighter}`);
    expect(text(highlighter)).toMatch(/hljs/);
    // The page itself never loads it: it is fetched on demand.
    expect(text('viewer.html')).not.toContain(highlighter);
  });

  it('keeps the icons small', () => {
    for (const [icon, budget] of Object.entries(BUDGET_ICON)) {
      const name = files().find((file) => new RegExp(`^${icon}\\.[0-9a-f]{12}\\.png$`).test(file));
      expect(text('viewer.html')).toContain(`"/${name}"`);
      expect(readFileSync(resolve(dir, name ?? '')).length).toBeLessThanOrEqual(budget);
    }
  });

  it('has two scripts, one stylesheet, two icons and the page, all fingerprinted', () => {
    const names = files();
    expect(names.filter((file) => /^viewer\.[0-9a-f]{12}\.js$/.test(file))).toHaveLength(2);
    expect(names.filter((file) => /^viewer\.[0-9a-f]{12}\.css$/.test(file))).toHaveLength(1);
    expect(names).toContain('viewer.html');
    expect(names.filter((file) => /^(touch-)?icon\.[0-9a-f]{12}\.png$/.test(file))).toHaveLength(2);
    expect(names).toHaveLength(6);
  });
});
