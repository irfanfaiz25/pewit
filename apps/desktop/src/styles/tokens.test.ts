// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

/** Returns the declarations inside the first rule that starts with `selector`. */
function ruleBody(selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`Selector not found: ${selector}`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    if (css[index] === '}') depth -= 1;
    if (depth === 0) return css.slice(open + 1, index);
  }
  throw new Error(`Unclosed rule: ${selector}`);
}

function declarations(body: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = match;
    if (name && value) map.set(name, value.trim());
  }
  return map;
}

describe('design tokens', () => {
  const paper = declarations(ruleBody(':root {'));
  const inkSystem = declarations(ruleBody(":root:not([data-theme='paper']) {"));
  const inkForced = declarations(ruleBody(":root[data-theme='ink'] {"));

  it('keeps the two Ink blocks identical', () => {
    expect(inkSystem).toEqual(inkForced);
  });

  it('defines every themed token in both Paper and Ink', () => {
    const themed = [...inkForced.keys()];
    expect(themed.length).toBeGreaterThan(30);
    for (const name of themed) {
      expect(paper.has(name), `${name} missing from Paper`).toBe(true);
    }
  });

  it('draws marks in the colours the copies of a picture are made with', () => {
    const rust = readFileSync(
      new URL('../../src-tauri/src/native/draw_marks.rs', import.meta.url),
      'utf8',
    );
    const hexOf = (name: string) => {
      const parts = new RegExp(`${name}: \\[f64; 3\\] = \\[([^\\]]+)\\]`).exec(rust)?.[1] ?? '';
      const bytes = parts.split(',').map((part) => Math.round(Number(part) * 255));
      return `#${bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    };
    expect(paper.get('--mark')).toBe(hexOf('MARK_RGB'));
    expect(paper.get('--mark-cover')).toBe(hexOf('COVER_RGB'));
    expect(paper.get('--mark-fill')).toBe(hexOf('FILL_RGB'));
    expect(paper.get('--mark-ink')).toBe(hexOf('INK_RGB'));
  });

  it('keeps the notch strip pure black in both themes', () => {
    expect(paper.get('--bg-notch')).toBe('#000000');
    expect(inkForced.get('--bg-notch')).toBe('#000000');
  });
});
