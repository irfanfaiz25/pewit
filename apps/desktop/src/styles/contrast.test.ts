// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Contrast of the design tokens against WCAG 2.2 AA (DESIGN.md, Accessibility): 4.5:1 for text,
 * 3:1 for the focus ring. `ink-3` is for disabled or decorative things only, so it is not checked.
 * A translucent background (Ink pills) is laid over the surface it sits on before measuring.
 */

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

type Rgb = [number, number, number];
interface Color {
  rgb: Rgb;
  alpha: number;
}

/** The declarations inside the first rule that starts with `selector`. */
function tokens(selector: string): Map<string, string> {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`Selector not found: ${selector}`);
  const open = css.indexOf('{', start);
  let depth = 0;
  let end = open;
  for (; end < css.length; end += 1) {
    if (css[end] === '{') depth += 1;
    if (css[end] === '}') depth -= 1;
    if (depth === 0) break;
  }
  const map = new Map<string, string>();
  for (const match of css.slice(open + 1, end).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    if (match[1] && match[2]) map.set(match[1], match[2].trim());
  }
  return map;
}

function parse(value: string): Color {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex?.[1]) {
    const n = parseInt(hex[1], 16);
    return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], alpha: 1 };
  }
  const fn = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(value);
  if (fn) {
    return {
      rgb: [Number(fn[1]), Number(fn[2]), Number(fn[3])],
      alpha: fn[4] === undefined ? 1 : Number(fn[4]),
    };
  }
  throw new Error(`Unsupported color: ${value}`);
}

/** The color as it looks when drawn over an opaque surface. */
function over(color: Color, surface: Rgb): Rgb {
  return color.rgb.map((c, i) => c * color.alpha + (surface[i] ?? 0) * (1 - color.alpha)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const PILLS = ['sage', 'butter', 'lilac', 'peach', 'sky', 'rose', 'teal', 'stone'];
const SURFACES = ['--bg-paper', '--bg-sunken', '--bg-card', '--bg-raised'];

const themes = {
  Paper: tokens(':root {'),
  Ink: tokens(":root[data-theme='ink'] {"),
};

describe.each(Object.entries(themes))('%s contrast', (_name, theme) => {
  const get = (token: string) => parse(theme.get(token) ?? 'missing');
  const rgb = (token: string) => over(get(token), [0, 0, 0]);
  const surfaceOf = (token: string) => over(get(token), [0, 0, 0]);

  it('reads body and secondary text on every surface', () => {
    for (const surface of SURFACES) {
      for (const text of ['--ink-1', '--ink-2']) {
        expect(
          ratio(rgb(text), surfaceOf(surface)),
          `${text} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('reads a number and a text on a picture, whatever is under them', () => {
    // The letters stand on their own ground, and its white edge sets that off, so the picture has no say.
    const solid = (name: string) => over(parse(themes.Paper.get(name) ?? 'missing'), [0, 0, 0]);
    expect(ratio(solid('--mark-ink'), solid('--mark-fill'))).toBeGreaterThanOrEqual(4.5);
  });

  it('reads the ink of a note on every paper colour', () => {
    const paper = themes.Paper;
    for (const color of ['none', ...PILLS]) {
      const name = `--sheet-${color}`;
      const sheet = over(parse(theme.get(name) ?? paper.get(name) ?? 'missing'), [0, 0, 0]);
      for (const text of ['--sheet-ink-1', '--sheet-ink-2', '--sheet-accent']) {
        const ink = over(parse(paper.get(text) ?? 'missing'), [0, 0, 0]);
        expect(ratio(ink, sheet), `${text} on ${name}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('reads the accent text on the surfaces it is used on', () => {
    for (const surface of ['--bg-paper', '--bg-card', '--bg-raised']) {
      expect(ratio(rgb('--accent-text'), surfaceOf(surface)), surface).toBeGreaterThanOrEqual(4.5);
    }
    const soft = over(get('--accent-soft'), surfaceOf('--bg-paper'));
    expect(ratio(rgb('--accent-text'), soft), 'accent-text on accent-soft').toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it('reads the text on an accent button', () => {
    for (const fill of ['--accent-fill', '--accent-hover']) {
      expect(ratio(rgb('--on-accent'), rgb(fill)), fill).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('reads the status colors as text', () => {
    for (const status of ['--success', '--warning', '--info', '--danger']) {
      for (const surface of ['--bg-paper', '--bg-card']) {
        expect(
          ratio(rgb(status), surfaceOf(surface)),
          `${status} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('reads every Space pill', () => {
    for (const pill of PILLS) {
      for (const surface of ['--bg-paper', '--bg-card']) {
        const background = over(get(`--pill-${pill}-bg`), surfaceOf(surface));
        expect(
          ratio(rgb(`--pill-${pill}-fg`), background),
          `${pill} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('shows the focus ring against the surfaces (3:1)', () => {
    for (const surface of SURFACES) {
      expect(ratio(rgb('--focus-ring'), surfaceOf(surface)), surface).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('glass (D-167)', () => {
  const ink = themes.Ink;
  const paper = themes.Paper;
  const glass = tokens('[data-glass] {');
  const solid = (name: string): Rgb =>
    over(parse(glass.get(name) ?? ink.get(name) ?? paper.get(name) ?? 'missing'), [0, 0, 0]);
  const share = Number(/^(\d+)%$/.exec(paper.get('--glass-foot') ?? '')?.[1]) / 100;
  /** The native effect over a white screen, from the screenshots of 20A: grey 51 is left of it under 55% black. */
  const WHITE_BEHIND = 51 / (1 - 0.55);
  const foot = Array<number>(3).fill(WHITE_BEHIND * (1 - share)) as Rgb;

  it('reads all text at the foot of the panel over a white screen', () => {
    for (const text of ['--ink-1', '--ink-2', '--accent-text', '--music-text', '--music-text-2']) {
      expect(ratio(solid(text), foot), text).toBeGreaterThanOrEqual(4.5);
    }
    for (const status of ['--success', '--warning', '--info', '--danger']) {
      expect(ratio(solid(status), foot), status).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('reads what is written in a field, its hint, and sees its icon (3:1)', () => {
    const field = over(parse(glass.get('--bg-field') ?? 'missing'), foot);
    for (const text of ['--ink-1', '--ink-field']) {
      expect(ratio(solid(text), field), text).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio(solid('--accent-text'), field)).toBeGreaterThanOrEqual(3);
  });
});

describe('system settings', () => {
  it('honors Increase Contrast: secondary text is primary and the hairlines are strong', () => {
    const block = /@media \(prefers-contrast: more\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(block).toMatch(/--ink-2:\s*var\(--ink-1\)/);
    expect(block).toMatch(/--line-subtle:\s*var\(--line-strong\)/);
    expect(block).toMatch(/--line-default:\s*var\(--line-strong\)/);
  });

  it('honors Reduce Motion: animations and transitions all but stop', () => {
    const index = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
    const block =
      /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(index)?.[1] ?? '';
    expect(block).toMatch(/animation-duration:\s*0\.01ms/);
    expect(block).toMatch(/transition-duration:\s*0\.01ms/);
  });
});
