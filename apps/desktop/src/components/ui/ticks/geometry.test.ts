import { describe, expect, it } from 'vitest';
import { DIAL, litCount, markerPath, ringPath, rowPath, tickAngle } from './geometry';

const marks = (path: string) => (path.match(/M/g) ?? []).length;

describe('litCount', () => {
  it('lights the share of the ticks', () => {
    expect(litCount(60, 0.62)).toBe(37);
    expect(litCount(100, 0.5)).toBe(50);
  });

  it('never says none or all when it is not so', () => {
    expect(litCount(60, 0.001)).toBe(1);
    expect(litCount(60, 0.999)).toBe(59);
    expect(litCount(60, 0)).toBe(0);
    expect(litCount(60, 1)).toBe(60);
  });

  it('holds with numbers that cannot be a share', () => {
    expect(litCount(60, Number.NaN)).toBe(0);
    expect(litCount(60, -2)).toBe(0);
    expect(litCount(60, 7)).toBe(60);
    expect(litCount(0, 0.5)).toBe(0);
    expect(litCount(1, 0.4)).toBe(1);
  });
});

describe('rowPath', () => {
  it('draws one mark per tick in the range', () => {
    expect(rowPath(0, 2, 5, 1, 15)).toBe('M2.5 1V15M7.5 1V15');
    expect(marks(rowPath(3, 10, 5, 1, 15))).toBe(7);
    expect(rowPath(4, 4, 5, 1, 15)).toBe('');
  });
});

describe('rings', () => {
  const plain = { count: 60, inner: 78, outer: 97 };
  const week = { count: 42, groups: 7, inner: 58, outer: 69 };

  it('goes all the way around once, clockwise from the top', () => {
    expect(tickAngle(plain, 0)).toBeCloseTo((3 * Math.PI) / 180);
    expect(tickAngle(plain, 59)).toBeCloseTo((357 * Math.PI) / 180);
    expect(marks(ringPath(plain))).toBe(60);
    expect(marks(ringPath(plain, 37))).toBe(23);
    expect(marks(ringPath(plain, 0, 999))).toBe(60);
  });

  it('leaves a wider gap between groups than inside one', () => {
    const inside = tickAngle(week, 1) - tickAngle(week, 0);
    const between = tickAngle(week, 6) - tickAngle(week, 5);
    expect(between).toBeGreaterThan(inside);
    // The gaps are shared out evenly: the last tick mirrors the first.
    expect(tickAngle(week, 41)).toBeCloseTo(2 * Math.PI - tickAngle(week, 0));
  });

  it('puts the marker where the clock is, a little longer than a tick', () => {
    expect(markerPath(plain, 0)).toBe(`M${DIAL / 2} 25L${DIAL / 2} -1`);
    expect(markerPath(plain, Number.NaN)).toBe(markerPath(plain, 0));
  });
});
