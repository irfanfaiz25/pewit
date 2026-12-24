import { describe, expect, it } from 'vitest';
import {
  formatElapsed,
  formatDuration,
  formatTokens,
  parseTokens,
  percentShare,
  startOfDay,
  timeAgo,
  windowShare,
  gaugeTone,
} from './format';

describe('formatTokens', () => {
  it('keeps three digits', () => {
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(1000)).toBe('1k');
    expect(formatTokens(12_400)).toBe('12.4k');
    expect(formatTokens(431_559_358)).toBe('432M');
    expect(formatTokens(3_200_000)).toBe('3.2M');
    expect(formatTokens(1_100_000_000)).toBe('1.1B');
  });
  it('never shows a negative or fractional count', () => {
    expect(formatTokens(-5)).toBe('0');
    expect(formatTokens(12.7)).toBe('13');
  });
});

describe('in Indonesian', () => {
  // Intl puts a no-break space between a number and its unit.
  const plain = (text: string) => text.replace(/\s/g, ' ');
  it('uses its own words, as "hr" would be read as a day', () => {
    expect(plain(formatTokens(12_400, 'id'))).toBe('12,4 rb');
    expect(plain(formatDuration(65 * 60_000, 'id'))).toBe('1 jam 5 menit');
    expect(plain(formatDuration(148 * 3_600_000, 'id'))).toBe('6 hari 4 jam');
    expect(plain(formatElapsed(125_000, 'id'))).toBe('2 menit 05 detik');
  });
});

describe('parseTokens', () => {
  it('reads plain numbers and k, M and B', () => {
    expect(parseTokens('500000')).toBe(500_000);
    expect(parseTokens('500k')).toBe(500_000);
    expect(parseTokens('1.5M')).toBe(1_500_000);
    expect(parseTokens('2 000 000')).toBe(2_000_000);
    expect(parseTokens('2,000,000')).toBe(2_000_000);
  });
  it('treats empty as no budget and refuses what is not a number', () => {
    expect(parseTokens('')).toBe(0);
    expect(parseTokens('   ')).toBe(0);
    expect(parseTokens('abc')).toBeNull();
    expect(parseTokens('-5')).toBeNull();
    expect(parseTokens('1e9')).toBeNull();
    expect(parseTokens('99999999999999999999')).toBeNull();
  });
});

describe('windowShare', () => {
  it('has no level without a budget', () => {
    expect(windowShare(500, 0)).toEqual({ fraction: 0, level: 'none', percent: 0 });
  });
  it('warns from 80% and is over from 100%', () => {
    expect(windowShare(79, 100).level).toBe('ok');
    expect(windowShare(80, 100).level).toBe('warn');
    expect(windowShare(100, 100).level).toBe('over');
    const over = windowShare(250, 100);
    expect(over.fraction).toBe(1);
    expect(over.percent).toBe(250);
  });
});

describe('timeAgo', () => {
  const now = 1_800_000_000_000;
  it('says it in the language asked', () => {
    expect(timeAgo(now - 5_000, now, 'en')).toBe('now');
    expect(timeAgo(now - 5 * 60_000, now, 'en')).toBe('5 minutes ago');
    expect(timeAgo(now - 3 * 3_600_000, now, 'en')).toBe('3 hours ago');
    expect(timeAgo(now - 86_400_000, now, 'en')).toBe('yesterday');
    expect(timeAgo(now - 5 * 60_000, now, 'id')).toContain('menit');
  });
});

describe('formatDuration and startOfDay', () => {
  it('formats a duration', () => {
    expect(formatDuration(42_000)).toBe('42 s');
    expect(formatDuration(5 * 60_000)).toBe('5 min');
    expect(formatDuration(65 * 60_000)).toBe('1 h 5 min');
    expect(formatDuration(2 * 3_600_000)).toBe('2 h');
  });
  it('starts the local day at midnight', () => {
    const noon = new Date(2026, 11, 20, 12, 30).getTime();
    expect(startOfDay(noon)).toBe(new Date(2026, 11, 20, 0, 0).getTime());
  });
});

describe('percentShare', () => {
  it('uses the same thresholds for the percent the plan reports', () => {
    expect(percentShare(79.4).level).toBe('ok');
    expect(percentShare(80).level).toBe('warn');
    expect(percentShare(100).level).toBe('over');
    expect(percentShare(31.4)).toEqual({ fraction: 0.314, level: 'ok', percent: 31 });
    expect(percentShare(140).fraction).toBe(1);
    expect(percentShare(Number.NaN).percent).toBe(0);
    expect(percentShare(-5).percent).toBe(0);
  });
});

describe('gaugeTone', () => {
  it('steps from green to red by the share used', () => {
    expect(gaugeTone(0, 'ok')).toBe('ok');
    expect(gaugeTone(49, 'ok')).toBe('ok');
    expect(gaugeTone(50, 'ok')).toBe('watch');
    expect(gaugeTone(74, 'ok')).toBe('watch');
    expect(gaugeTone(75, 'ok')).toBe('high');
    expect(gaugeTone(89, 'warn')).toBe('high');
    expect(gaugeTone(90, 'warn')).toBe('max');
    expect(gaugeTone(140, 'over')).toBe('max');
  });

  it('has no colour without a budget', () => {
    expect(gaugeTone(0, 'none')).toBe('none');
  });
});

describe('formatElapsed', () => {
  it('counts seconds in the first minute, then minutes with seconds, then hours', () => {
    expect(formatElapsed(0)).toBe('0 s');
    expect(formatElapsed(42_900)).toBe('42 s');
    expect(formatElapsed(134_000)).toBe('2 min 14 s');
    expect(formatElapsed(125_000)).toBe('2 min 05 s');
    expect(formatElapsed(3_900_000)).toBe('1 h 5 min');
    expect(formatElapsed(7_200_000)).toBe('2 h');
    expect(formatElapsed(-5)).toBe('0 s');
  });
});

describe('formatDuration from a day on (D-139)', () => {
  const hour = 3_600_000;
  it('says days and hours', () => {
    expect(formatDuration(23 * hour + 59 * 60_000)).toBe('23 h 59 min');
    expect(formatDuration(24 * hour)).toBe('1 d');
    expect(formatDuration(148 * hour + 12 * 60_000)).toBe('6 d 4 h');
  });
});
