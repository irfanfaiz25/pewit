import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The page gets both as one file (`scripts/build-viewer.mjs`).
const css = ['viewer.css', 'findings.css']
  .map((name) => readFileSync(resolve(__dirname, `../../viewer/${name}`), 'utf8'))
  .join('\n');

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

/** The colour properties (`--name: #rrggbb`) written in `source`. */
function colours(source: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, name, value] of source.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6});/gi))
    if (name && value) found[name] = value;
  return found;
}

/** The text of the `{ … }` that opens at the first `{` after `selector`, which must exist. */
function block(selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`no ${selector}`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') depth -= 1;
    if (depth === 0) return css.slice(open + 1, i);
  }
  throw new Error(`unclosed ${selector}`);
}

const light = colours(block(':root {'));
const darkByMedia = colours(block('@media (prefers-color-scheme: dark)'));
const darkByChoice = colours(block(":root[data-theme='dark']"));
const printed = colours(block('@media print'));
const dark = { ...light, ...darkByChoice };

describe('the colours of the page', () => {
  it.each([
    ['light', light],
    ['dark', dark],
  ])('every code colour reads at 4.5:1 on the code background in %s', (_name, set) => {
    const names = Object.keys(set).filter((name) => name.startsWith('code-'));
    expect(names.length).toBeGreaterThanOrEqual(7);
    for (const name of names) {
      expect(contrast(set[name] ?? '', set['sunken'] ?? ''), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the text and the callouts readable in both themes', () => {
    for (const set of [light, dark]) {
      expect(contrast(set['ink'] ?? '', set['paper'] ?? '')).toBeGreaterThanOrEqual(7);
      expect(contrast(set['ink-2'] ?? '', set['paper'] ?? '')).toBeGreaterThanOrEqual(4.5);
      for (const kind of ['note', 'tip', 'important', 'warning', 'caution'])
        expect(contrast(set[kind] ?? '', set['card'] ?? ''), kind).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('chooses dark the same way by the system and by the reader, so the two never drift apart', () => {
    expect(Object.keys(darkByMedia).length).toBeGreaterThan(10);
    expect(darkByChoice).toEqual(darkByMedia);
  });

  it('prints with the light colours, whatever the screen was set to', () => {
    const lightOnly = Object.fromEntries(Object.entries(light).filter(([name]) => name in printed));
    expect(printed).toEqual(lightOnly);
    expect(Object.keys(printed).length).toBe(Object.keys(darkByMedia).length);
  });

  it('gives both themes the same set of code colours, and none the same colour', () => {
    const names = (set: Record<string, string>) =>
      Object.keys(set).filter((n) => n.startsWith('code-'));
    expect(names(dark).sort()).toEqual(names(light).sort());
    expect(names(darkByChoice).filter((n) => darkByChoice[n] === light[n])).toEqual([]);
  });
});

describe('the print stylesheet', () => {
  const print = block('@media print {\n  body');

  it('exists, and removes what only works on a screen', () => {
    expect(print).toMatch(/\.tools[^{]*\{\s*display:\s*none/);
    expect(print).toContain('.toc');
    expect(print).toContain('.copy');
  });

  it('lets tables and code break across pages instead of hiding their ends', () => {
    expect(print).toMatch(/overflow:\s*visible/);
    expect(print).toMatch(/white-space:\s*pre-wrap/);
    expect(print).toMatch(/table-header-group/);
  });

  it('writes the address after outside links, never after links inside the page (they hold the key)', () => {
    expect(print).toMatch(/a\[href\^='http'\]:not\(\.jump, \.bundle-link\)::after/);
    expect(print).not.toMatch(/a\.jump::after|a\[href\^='#'\]::after/);
  });
});

describe('the PDF', () => {
  const print = block('@media print {\n  body');

  it('has one text size, whatever the reader chose for the screen', () => {
    expect(print).toMatch(/:root,\s*:root\[data-size\]\s*\{\s*font-size:/);
  });

  it('numbers its pages, and leaves out what is about the link', () => {
    expect(print).toContain('counter(page)');
    expect(print).toMatch(/footer\s*\{\s*display:\s*none/);
  });

  it('draws a tick instead of filling the box, because browsers leave backgrounds out', () => {
    expect(print).toMatch(/\.box\.done\s*\{[^}]*background:\s*none/);
  });
});

describe('the colours the page names', () => {
  it('are all defined', () => {
    const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1]));
    const missing = [...used].filter((name) => !css.includes(`${name}:`));
    expect(missing).toEqual([]);
  });
});

describe('the reader’s choices', () => {
  it('scale the whole page through the root font size', () => {
    expect(css).toMatch(/:root\[data-size='small'\]\s*\{\s*font-size:/);
    expect(css).toMatch(/:root\[data-size='large'\]\s*\{\s*font-size:/);
  });
});
