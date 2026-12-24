import { useEffect, useState } from 'react';

/** Three colours of an album: `a` and `b` glow behind things, `c` is the light one that carries dark text. */
export interface Palette {
  a: string;
  b: string;
  c: string;
}

type Hsl = readonly [hue: number, saturation: number, lightness: number];

const BINS = 12;
const DEGREES = 360 / BINS;
/** The side of the small copy of the artwork that is read. */
const SAMPLE = 24;
/** Contrast that `c` must have with the dark text on it (AAA for normal text). */
export const TEXT_CONTRAST = 7;
/** `--music-ink`, the text on `c` (a test keeps them equal). */
export const INK_RGB = [20, 17, 13] as const;

function toHsl(r: number, g: number, b: number): Hsl {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, s, l];
}

export function toRgb([h, s, l]: Hsl): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const f = (n: number) =>
    l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as [number, number, number];
}

function luminance(rgb: readonly number[]): number {
  const [r = 0, g = 0, b = 0] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(one: readonly number[], two: readonly number[]): number {
  const [low, high] = [luminance(one), luminance(two)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

const css = (color: Hsl) => `rgb(${toRgb(color).join(' ')})`;

/** The palette around up to three hues; `strength` is how colourful the album is (0 for black and white). */
function fromHues(hues: readonly number[], strength: number): Palette {
  const [first = 0, second = first + 40, third = first - 40] = hues;
  const vivid = (s: number) => Math.min(1, s * Math.min(1, strength));
  let light: Hsl = [first, vivid(0.9), 0.7];
  // A blue needs to be much lighter than a yellow to carry dark text.
  while (contrast(toRgb(light), INK_RGB) < TEXT_CONTRAST && light[2] < 0.95) {
    light = [light[0], light[1], light[2] + 0.02];
  }
  return {
    a: css([third, vivid(0.8), 0.58]),
    b: css([second, vivid(0.75), 0.42]),
    c: css(light),
  };
}

/** The palette of a picture, from its RGBA pixels: its strongest hues, made light or deep enough to be used. */
export function paletteOf(pixels: ArrayLike<number>): Palette {
  const weights = new Array<number>(BINS).fill(0);
  const hues = new Array<number>(BINS).fill(0);
  let total = 0;
  let count = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if ((pixels[i + 3] ?? 0) < 128) continue;
    count += 1;
    const [h, s, l] = toHsl(pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0);
    // Near black and near white have a hue nobody sees.
    const weight = s * (1 - Math.abs(2 * l - 1));
    const bin = Math.floor(h / DEGREES) % BINS;
    weights[bin] = (weights[bin] ?? 0) + weight;
    hues[bin] = (hues[bin] ?? 0) + (h - bin * DEGREES) * weight;
    total += weight;
  }
  const colourful = count ? total / count : 0;
  if (colourful < 0.03) return fromHues([40, 40, 40], 0.18);
  const picked: number[] = [];
  const order = weights.map((_, bin) => bin).sort((x, y) => (weights[y] ?? 0) - (weights[x] ?? 0));
  for (const bin of order) {
    const weight = weights[bin] ?? 0;
    if (weight < total * 0.06 || picked.length === 3) break;
    const hue = bin * DEGREES + (hues[bin] ?? 0) / weight;
    const apart = (other: number) => Math.min(Math.abs(hue - other), 360 - Math.abs(hue - other));
    if (picked.every((other) => apart(other) >= DEGREES)) picked.push(hue);
  }
  return fromHues(picked, Math.min(1, 0.45 + colourful * 2));
}

/** The colours of a track without artwork: always the same for the same name. */
export function paletteOfName(name: string): Palette {
  let hash = 7;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const hue = hash % 360;
  return fromHues([hue, hue + 70, hue - 50], 0.85);
}

async function readPalette(url: string): Promise<Palette | null> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE;
  canvas.height = SAMPLE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, SAMPLE, SAMPLE);
  return paletteOf(context.getImageData(0, 0, SAMPLE, SAMPLE).data);
}

/** The colours to draw a track in: its album's, or ones made from its name until (or unless) there are any. */
export function usePalette(art: string | null, name: string): Palette {
  const [read, setRead] = useState<{ art: string; palette: Palette } | null>(null);
  useEffect(() => {
    if (!art) return;
    let gone = false;
    readPalette(art)
      .then((palette) => {
        if (!gone && palette) setRead({ art, palette });
      })
      // A picture that cannot be read is no reason to show nothing.
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [art]);
  return read && read.art === art ? read.palette : paletteOfName(name);
}
