import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, INK_RGB, paletteOf, paletteOfName, TEXT_CONTRAST } from './palette';

const rgb = (color: string) => (color.match(/\d+/g) ?? []).map(Number);
const picture = (...colors: [number, number, number][]) =>
  colors.flatMap((color) => Array.from({ length: 50 }, () => [...color, 255]).flat());

describe('the colours of an album', () => {
  it('keeps the dark text on the light colour readable for every hue', () => {
    for (let hue = 0; hue < 360; hue += 5) {
      const f = (n: number) => {
        const k = (n + hue / 60) % 6;
        return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))));
      };
      const { c } = paletteOf(picture([f(5), f(3), f(1)]));
      expect(contrast(rgb(c), INK_RGB)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });

  it('is calm for a black and white cover, and does not fail without pixels', () => {
    for (const pixels of [picture([0, 0, 0], [255, 255, 255], [128, 128, 128]), []]) {
      const [r = 0, g = 0, b = 0] = rgb(paletteOf(pixels).c);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(40);
    }
  });

  it('takes the strongest hue, and ignores what is transparent', () => {
    const red = paletteOf(picture([220, 30, 30], [220, 30, 30], [20, 40, 200]));
    const [r = 0, , b = 0] = rgb(red.c);
    expect(r).toBeGreaterThan(b);
    expect(paletteOf([255, 0, 0, 0, 0, 0, 255, 255])).toEqual(paletteOf([0, 0, 255, 255]));
  });

  it('gives a name always the same colours', () => {
    expect(paletteOfName('Porch')).toEqual(paletteOfName('Porch'));
    expect(paletteOfName('Porch')).not.toEqual(paletteOfName('Rain'));
    expect(paletteOfName('')).toEqual(paletteOfName(''));
  });

  it('measures against the same dark text as the stylesheet', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    const hex = INK_RGB.map((part) => part.toString(16).padStart(2, '0')).join('');
    expect(css).toContain(`--music-ink: #${hex};`);
  });
});
