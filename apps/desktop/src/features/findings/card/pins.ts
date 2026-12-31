import type { Mark } from '@/lib/ipc/findings';

/**
 * Where a number or a text on a picture sits, how large it is and where its lines break (D-189): the same rule as
 * `domain/findings/pins.rs`, which the copies are drawn with. `pins.cases.json` holds what both must answer. All sizes are
 * in points of the copy.
 */

/** The longest side of the copy in points, as in Rust. A larger copy has more pixels for each. */
const COPY_SIDE = 1600;
const SIZE_SHARE = 0.028;
const MIN_SIZE = 14;
const LINE_LETTERS = 20;
/** The rest in parts of the letters' size; see `pins.rs`. */
const LINE = 1.25;
const CAPITAL = 0.705;
const PAD_X = 0.5;
const PAD_Y = 0.2;
const ROUND = 1.7;
const EDGE = 0.09;
const CORNER = 0.45;
const FITS = 5;

export interface Pin {
  x: number;
  y: number;
  width: number;
  height: number;
  edge: number;
  corner: number;
  /** The size of the letters. */
  size: number;
  lines: { text: string; x: number; baseline: number; width: number }[];
}

/** How wide a line is with letters of this size. */
export type Measure = (text: string, size: number) => number;

/** The copy a picture is drawn on, and how many of the picture's points one of its points is. */
export function copyOf(width: number, height: number) {
  const scale = Math.max(1, Math.max(width, height) / COPY_SIDE);
  return { width: width / scale, height: height / scale, scale };
}

const lettersOf = (text: string) => [...text].length;

function linesOf(text: string): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && lettersOf(last) + 1 + lettersOf(word) <= LINE_LETTERS) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else lines.push(word);
  }
  return lines;
}

const within = (value: number, most: number) => Math.min(Math.max(value, 0), Math.max(most, 0));

/** Lays out a number or a text on a copy of this size; `null` for the other marks. */
export function pinOf(mark: Mark, width: number, height: number, measure: Measure): Pin | null {
  const number = mark.kind === 'number';
  if (!number && mark.kind !== 'text') return null;
  const texts = number ? [String(mark.number ?? '')] : linesOf(mark.text ?? '');
  const natural = Math.max(Math.max(width, height) * SIZE_SHARE, MIN_SIZE);
  const partsAt = (size: number) => {
    const widths = texts.map((text) => measure(text, size) / size);
    const inner = number ? ROUND : Math.max(...widths) + 2 * PAD_X;
    const tall = number ? ROUND : texts.length * LINE + 2 * PAD_Y;
    return { widths, outerWidth: inner + 2 * EDGE, outerHeight: tall + 2 * EDGE };
  };
  let size = natural;
  let parts = partsAt(size);
  for (let round = 0; round < FITS; round += 1) {
    const fits = Math.min(natural, width / parts.outerWidth, height / parts.outerHeight);
    if (Math.abs(fits - size) < size * 0.001) break;
    size = fits;
    parts = partsAt(size);
  }
  const { widths, outerWidth, outerHeight } = parts;
  const [w, h] = [outerWidth * size, outerHeight * size];
  const anchor = number ? 0.5 : 0;
  const x = within(mark.x1 * width - anchor * w, width - w);
  const y = within(mark.y1 * height - anchor * h, height - h);
  const first = (outerHeight - texts.length * LINE) / 2 + (LINE + CAPITAL) / 2;
  return {
    ...{ x, y, width: w, height: h, size },
    edge: EDGE * size,
    corner: number ? w / 2 : CORNER * size,
    lines: texts.map((text, row) => {
      const wide = widths[row] ?? 0;
      return {
        text,
        x: x + (number ? (outerWidth - wide) / 2 : EDGE + PAD_X) * size,
        baseline: y + (first + row * LINE) * size,
        width: wide * size,
      };
    }),
  };
}

let pen: CanvasRenderingContext2D | null | undefined;

/** Measures with the system font, as AppKit does. Without a canvas (a test page) every letter is a little over half as wide. */
export const measured: Measure = (text, size) => {
  if (pen === undefined) pen = document.createElement('canvas').getContext('2d') ?? null;
  if (!pen) return lettersOf(text) * size * 0.56;
  pen.font = `600 ${size}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
  return pen.measureText(text).width;
};

/** The mark at the place where it is seen: one put too near an edge is shown further in. Others stay as they are. */
export function settled(mark: Mark, width: number, height: number, measure = measured): Mark {
  const copy = copyOf(width, height);
  const pin = pinOf(mark, copy.width, copy.height, measure);
  if (!pin) return mark;
  const anchor = mark.kind === 'number' ? 0.5 : 0;
  const x = within((pin.x + anchor * pin.width) / copy.width, 1);
  const y = within((pin.y + anchor * pin.height) / copy.height, 1);
  return { ...mark, x1: x, x2: x, y1: y, y2: y };
}
