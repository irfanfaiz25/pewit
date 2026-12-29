import { describe, expect, it } from 'vitest';
import type { Mark } from '@/lib/ipc/findings';
import cases from './pins.cases.json';
import { copyOf, pinOf, settled } from './pins';

/** Every letter half as wide as it is tall. */
const half = (text: string, size: number) => ([...text].length * size) / 2;

describe('numbers and texts on a picture', () => {
  it.each(cases.map((one) => [one.mark.text ?? `number ${one.mark.number}`, one] as const))(
    'sits as in the file that is drawn: %s',
    (_, { picture, mark, widths, size, box, lines }) => {
      const [width = 0, height = 0] = picture;
      const pin = pinOf(mark as Mark, width, height, (text, at) => {
        const row = lines.findIndex(([line]) => line === text);
        expect(row, `the line "${text}"`).not.toBe(-1);
        return (widths[row] ?? 0) * at;
      });
      expect(pin?.lines.map((line) => line.text)).toEqual(lines.map(([text]) => text));
      const got = [pin?.size, pin?.x, pin?.y, pin?.width, pin?.height].map(Number);
      const wanted = [size, ...box];
      for (const line of pin?.lines ?? []) got.push(line.x, line.baseline);
      for (const [, x, baseline] of lines) wanted.push(Number(x), Number(baseline));
      expect(got).toHaveLength(wanted.length);
      // The widths in the file are rounded.
      got.forEach((value, at) => expect(Math.abs(value - (wanted[at] ?? NaN))).toBeLessThan(0.1));
    },
  );

  it('is laid out on the copy, which is never larger than the picture', () => {
    expect(copyOf(3200, 1800)).toEqual({ width: 1600, height: 900, scale: 2 });
    expect(copyOf(400, 200)).toEqual({ width: 400, height: 200, scale: 1 });
  });

  it('settles where it is seen, and stays there', () => {
    const far: Mark = { kind: 'text', x1: 1, y1: 1, x2: 1, y2: 1, text: 'Too far' };
    const near = settled(far, 3200, 1800, half);
    expect(near.x1).toBeLessThan(0.95);
    expect(near.y1).toBeLessThan(0.95);
    const again = settled(near, 3200, 1800, half);
    expect(again.x1).toBeCloseTo(near.x1);
    expect(again.y1).toBeCloseTo(near.y1);
    const box: Mark = { ...far, kind: 'box' };
    expect(settled(box, 100, 100, half)).toBe(box);
  });
});
