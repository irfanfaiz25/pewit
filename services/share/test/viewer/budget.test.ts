import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

// A page that opens a link should stay light: it is what the reader waits for. These are ceilings, not goals; a
// change that goes over one says so here and the decision is made in the open (like the app's budget, D-062).
// `highlighter` is fetched only by a doc that has code with a language, after the page is shown (D-084), and `findings`
// only for a link of findings (D-163); looking closely at a picture took it from 13.7 to 16.1 KB, and the
// style sheet, which is one for all pages, from 7.6 to 8.2 KB (22C). Recordings took them to 18 and 8.4 KB (22J), and the
// place of a picture that is on its way the style sheet to 8.8 KB (D-217).
const BUDGET_GZIP = {
  js: 75 * 1024,
  highlighter: 60 * 1024,
  findings: 19 * 1024,
  css: 9 * 1024,
  html: 1024,
};
/** A PNG is compressed already. The tab's icon is fetched on each first visit, the other only by iOS. */
const BUDGET_ICON = { icon: 4 * 1024, 'touch-icon': 40 * 1024 };

const dir = resolve(__dirname, '../../public');
const files = () => readdirSync(dir).sort();
const gzipped = (name: string) => gzipSync(readFileSync(resolve(dir, name)), { level: 9 }).length;
const text = (name: string) => readFileSync(resolve(dir, name), 'utf8');

/** The script the page names, and the two that the page's script names. */
function scripts(): { page: string; highlighter: string; findings: string } {
  const all = files().filter((file) => /^viewer\.[0-9a-f]{12}\.js$/.test(file));
  const page = all.find((file) => text('viewer.html').includes(file));
  const highlighter = all.find((file) => file !== page && text(file).includes('hljs'));
  const findings = all.find((file) => file !== page && file !== highlighter);
  if (page === undefined || highlighter === undefined || findings === undefined)
    throw new Error('scripts missing (run the build)');
  return { page, highlighter, findings };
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

  it('keeps the page of findings, which only such a link loads, under its budget and out of the rest', () => {
    const { page, findings } = scripts();
    expect(gzipped(findings)).toBeLessThanOrEqual(BUDGET_GZIP.findings);
    expect(text(page)).toContain(`/${findings}`);
    expect(text(page)).not.toContain('Mark as fixed');
    expect(text(findings)).toContain('Mark as fixed');
    expect(text('viewer.html')).not.toContain(findings);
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

  it('has three scripts, one stylesheet, two icons and the page, all fingerprinted', () => {
    const names = files();
    expect(names.filter((file) => /^viewer\.[0-9a-f]{12}\.js$/.test(file))).toHaveLength(3);
    expect(names.filter((file) => /^viewer\.[0-9a-f]{12}\.css$/.test(file))).toHaveLength(1);
    expect(names).toContain('viewer.html');
    expect(names.filter((file) => /^(touch-)?icon\.[0-9a-f]{12}\.png$/.test(file))).toHaveLength(2);
    expect(names).toHaveLength(7);
  });
});
