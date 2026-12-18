import { describe, expect, it } from 'vitest';
import type { BundleOffer } from '@/lib/ipc/share';
import { defaultChoice, fits, formatSize, totalBytes } from './bundleChoice';

const MB = 1024 * 1024;
const offer = (mainBytes: number, sizes: number[]): BundleOffer => ({
  mainBytes,
  maxBytes: MB,
  docs: sizes.map((bytes, index) => ({
    docId: `d${index}`,
    title: `Doc ${index}`,
    path: `Work/doc-${index}.md`,
    bytes,
  })),
});

describe('formatSize', () => {
  it('says bytes, kilobytes and megabytes', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(900)).toBe('900 B');
    expect(formatSize(1024)).toBe('1 KB');
    expect(formatSize(1500)).toBe('1 KB');
    expect(formatSize(MB)).toBe('1.0 MB');
    expect(formatSize(MB * 1.25)).toBe('1.3 MB');
  });
});

describe('what fits in one link', () => {
  it('adds the doc itself and every chosen doc', () => {
    const o = offer(1000, [200, 300, 400]);
    expect(totalBytes(o, new Set())).toBe(1000);
    expect(totalBytes(o, new Set(['d0', 'd2']))).toBe(1600);
    expect(totalBytes(o, new Set(['nope']))).toBe(1000);
  });

  it('keeps a little room under the limit', () => {
    expect(fits(offer(MB - 16 * 1024, []), new Set())).toBe(true);
    expect(fits(offer(MB - 16 * 1024 + 1, []), new Set())).toBe(false);
  });

  it('ticks every doc that fits, in order, and leaves out the first that would not', () => {
    expect([...defaultChoice(offer(100, [200, 300]))]).toEqual(['d0', 'd1']);
    const big = offer(100, [100, MB, 100]);
    // The big one does not fit, and a later small one still does.
    expect([...defaultChoice(big)]).toEqual(['d0', 'd2']);
    expect(defaultChoice(offer(100, [])).size).toBe(0);
    // Even the doc alone may be too big: nothing is ticked.
    expect(defaultChoice(offer(MB, [1])).size).toBe(0);
  });
});
