import { describe, expect, it } from 'vitest';
import { clockShare, FIVE_HOUR_MINUTES, projectedPercent } from './pace';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const window = (usedPercent: number, leftMinutes: number, windowMinutes: number | null = null) => ({
  usedPercent,
  resetsAt: NOW + leftMinutes * MINUTE,
  windowMinutes,
});

describe('clockShare', () => {
  it('says how much of the window has gone by', () => {
    expect(clockShare(NOW + 95 * MINUTE, FIVE_HOUR_MINUTES, NOW)).toBeCloseTo(0.683, 3);
  });

  it('says nothing for a window that ended, or that is longer than it can be', () => {
    expect(clockShare(NOW - 1, FIVE_HOUR_MINUTES, NOW)).toBeNull();
    expect(clockShare(NOW + 301 * MINUTE, FIVE_HOUR_MINUTES, NOW)).toBeNull();
    expect(clockShare(Number.NaN, FIVE_HOUR_MINUTES, NOW)).toBeNull();
    expect(clockShare(NOW + 1, 0, NOW)).toBeNull();
  });
});

describe('projectedPercent', () => {
  it('goes on at the same pace until the reset', () => {
    expect(projectedPercent(window(62, 95), FIVE_HOUR_MINUTES, NOW)).toBe(91);
    // Above the limit is worth knowing: it runs out before the reset.
    expect(projectedPercent(window(80, 150), FIVE_HOUR_MINUTES, NOW)).toBe(160);
  });

  it("uses the window's own length when the tool gives one", () => {
    expect(projectedPercent(window(20, 21_600, 43_200), FIVE_HOUR_MINUTES, NOW)).toBe(40);
  });

  it('keeps quiet when it would be a guess', () => {
    expect(projectedPercent(window(5, 290), FIVE_HOUR_MINUTES, NOW)).toBeNull();
    expect(projectedPercent(window(0, 95), FIVE_HOUR_MINUTES, NOW)).toBeNull();
    expect(projectedPercent(window(100, 95), FIVE_HOUR_MINUTES, NOW)).toBeNull();
    expect(projectedPercent(window(62, 900), FIVE_HOUR_MINUTES, NOW)).toBeNull();
  });
});
