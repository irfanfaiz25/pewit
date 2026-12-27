import { describe, expect, it } from 'vitest';
import { inBandung, TIMES } from '@/test/prayer';
import { arcRange, hm, leftText, minutesUntil, minuteThere } from './times';

describe('prayer times on the screen', () => {
  it('writes minutes as a clock does', () => {
    expect([0, 242, 1165, 1439].map(hm)).toEqual(['00:00', '04:02', '19:25', '23:59']);
  });

  it('reads the clock of the city, whatever the Mac shows', () => {
    const at = inBandung('23:30');
    expect(minuteThere(at, 'WIB')).toBe(23 * 60 + 30);
    // An hour and two hours on: already tomorrow.
    expect(minuteThere(at, 'WITA')).toBe(30);
    expect(minuteThere(at, 'WIT')).toBe(90);
  });

  it('rounds the time left up, and never says less than none', () => {
    const at = inBandung('15:20');
    expect(minutesUntil(at, inBandung('14:00'))).toBe(80);
    expect(minutesUntil(at, at - 30_000)).toBe(1);
    expect(minutesUntil(at, at)).toBe(0);
    expect(minutesUntil(at, at + 60_000)).toBe(0);
  });

  it('says hours and minutes only when there are any', () => {
    expect(leftText(45)).toEqual({ key: 'prayer.left.minutes', values: { h: 0, m: 45 } });
    expect(leftText(120)).toEqual({ key: 'prayer.left.hours', values: { h: 2, m: 0 } });
    expect(leftText(80)).toEqual({ key: 'prayer.left.both', values: { h: 1, m: 20 } });
  });

  it('draws the day from before Subuh to after Isya', () => {
    const range = arcRange(TIMES);
    expect(range.from).toBeLessThan(TIMES.subuh);
    expect(range.to).toBeGreaterThan(TIMES.isya);
  });
});
