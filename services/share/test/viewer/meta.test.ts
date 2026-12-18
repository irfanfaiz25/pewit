import { describe, expect, it } from 'vitest';
import { metaLine, readingMinutes } from '../../viewer/meta';

const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
const strings = {
  updated: (date: string) => `Updated ${date}`,
  readTime: (minutes: number) => `${minutes} min read`,
};

describe('readingMinutes', () => {
  it.each([
    [0, 1],
    [1, 1],
    [200, 1],
    [201, 2],
    [1000, 5],
    [3000, 15],
  ])('%i words take %i minutes', (count, minutes) => {
    expect(readingMinutes(words(count))).toBe(minutes);
  });

  it('counts an empty text as one minute, never zero', () => {
    expect(readingMinutes('')).toBe(1);
    expect(readingMinutes('   \n ')).toBe(1);
  });

  it('counts Chinese, Japanese and Korean by character', () => {
    expect(readingMinutes('字'.repeat(400))).toBe(1);
    expect(readingMinutes('字'.repeat(401))).toBe(2);
    expect(readingMinutes('あ'.repeat(800))).toBe(2);
    expect(readingMinutes('한'.repeat(1200))).toBe(3);
  });

  it('mixes the two kinds, and counts numbers and accented words', () => {
    expect(readingMinutes(`${words(100)} ${'字'.repeat(200)}`)).toBe(1);
    expect(readingMinutes(`${words(100)} ${'字'.repeat(300)}`)).toBe(2);
    expect(readingMinutes('café naïve 2026 don’t well-known')).toBe(1);
  });
});

describe('metaLine', () => {
  const at = Date.UTC(2026, 11, 18, 12);

  it('says when and how long, with a machine-readable time', () => {
    const line = metaLine(at, words(450), strings, 'en-US');
    expect(line?.textContent).toBe('Updated Dec 18, 2026 · 3 min read');
    expect(line?.querySelector('time')?.dateTime).toBe(new Date(at).toISOString());
  });

  it('speaks Indonesian dates through the browser', () => {
    const line = metaLine(
      at,
      words(10),
      { updated: (d) => `Diperbarui ${d}`, readTime: (m) => `${m} menit baca` },
      'id-ID',
    );
    expect(line?.textContent).toBe('Diperbarui 18 Des 2026 · 1 menit baca');
  });

  it('leaves out a date that is missing or invalid, and keeps the reading time', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const line = metaLine(bad, words(10), strings, 'en');
      expect(line?.textContent).toBe('1 min read');
      expect(line?.querySelector('time')).toBeNull();
    }
  });

  it('leaves out the reading time of an empty doc, and the whole line when both are missing', () => {
    expect(metaLine(at, '  ', strings, 'en')?.textContent).toBe('Updated Dec 18, 2026');
    expect(metaLine(0, '', strings, 'en')).toBeNull();
  });

  it('survives a date too far away to format', () => {
    expect(() => metaLine(8.64e15 + 1, words(5), strings, 'en')).not.toThrow();
  });
});
