import { describe, expect, it } from 'vitest';
import { fitTitle, glideMs, titleParts, type Fits } from './title';

describe('titleParts', () => {
  it.each([
    ['Bohemian Rhapsody - Remastered 2011', 'Bohemian Rhapsody', 'Remastered 2011'],
    ['Umbrella (feat. JAY-Z)', 'Umbrella', '(feat. JAY-Z)'],
    ['Song (feat. A) - Live at Wembley', 'Song', '(feat. A) - Live at Wembley'],
    ['Song [Deluxe] (Live)', 'Song', '[Deluxe] (Live)'],
    ['Song feat. Someone Else', 'Song', 'feat. Someone Else'],
    ['夜に駆ける（Live）', '夜に駆ける', '（Live）'],
  ])('takes the ending off %s', (title, main, ending) => {
    expect(titleParts(title)).toEqual({ main, ending });
  });

  it.each([
    'Kota Ini Tak Sama Tanpamu',
    'Hindia - Evaluasi', // the song itself is behind the dash
    '(What’s the Story) Morning Glory?',
    '(Interlude)',
    'Left Alone',
    '',
  ])('leaves "%s" whole', (title) => {
    expect(titleParts(title)).toEqual({ main: title, ending: '' });
  });
});

describe('fitTitle', () => {
  /** Every letter is half as wide as its size, in a place of 200 px. */
  const fits: Fits = (text, size, lines) => (text.length * size) / 2 <= 200 * lines;
  const fit = (title: string, maxLines: 1 | 2 = 2) => fitTitle(title, [20, 16, 10], maxLines, fits);

  it('is one large line when that fits, with its ending', () => {
    expect(fit('Song (Live)')).toEqual({ size: 20, lines: 1, split: false });
  });
  it('gives the ending a line of its own before it breaks the name', () => {
    expect(fit('A Song of Some Size (Remastered 2011)')).toEqual({
      size: 20,
      lines: 1,
      split: true,
    });
    expect(fit(`${'a'.repeat(90)} (Live)`)).toEqual({ size: 10, lines: 1, split: true });
  });
  it('breaks over two lines at the largest size that fits', () => {
    expect(fit('a'.repeat(45))).toEqual({ size: 16, lines: 2, split: false });
    expect(fit('a'.repeat(75))).toEqual({ size: 10, lines: 2, split: false });
  });
  it('is one line that glides when nothing fits, or where there is one line only', () => {
    expect(fit('a'.repeat(120))).toEqual({ size: 10, lines: 1, split: false });
    expect(fit('a'.repeat(120), 1)).toEqual({ size: 20, lines: 1, split: false });
  });
});

it('glides at one speed, and never in a jerk', () => {
  expect(glideMs(240)).toBeGreaterThan(glideMs(120));
  expect(glideMs(2)).toBe(glideMs(40));
});
