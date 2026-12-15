import { describe, expect, it } from 'vitest';
import { ago } from './edited';

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const minutes = (n: number) => NOW - n * 60_000;
const hours = (n: number) => minutes(n * 60);
const days = (n: number) => hours(n * 24);

describe('ago', () => {
  it('says "now" for the last moments', () => {
    expect(ago(NOW - 10_000, NOW, 'en')).toBe('now');
    expect(ago(NOW, NOW, 'en')).toBe('now');
  });

  it('counts minutes, hours and days in English', () => {
    expect(ago(minutes(5), NOW, 'en')).toBe('5 minutes ago');
    expect(ago(minutes(1), NOW, 'en')).toBe('1 minute ago');
    expect(ago(hours(3), NOW, 'en')).toBe('3 hours ago');
    expect(ago(days(1), NOW, 'en')).toBe('yesterday');
    expect(ago(days(4), NOW, 'en')).toBe('4 days ago');
  });

  it('speaks Indonesian', () => {
    expect(ago(hours(3), NOW, 'id')).toBe('3 jam yang lalu');
    expect(ago(days(1), NOW, 'id')).toBe('kemarin');
  });

  it('gives the date after a week, not a count of weeks', () => {
    const text = ago(days(30), NOW, 'en');
    expect(text).toMatch(/Nov/);
    expect(text).toMatch(/2026/);
  });

  it('copes with a time in the future', () => {
    expect(ago(NOW + 3 * 3_600_000, NOW, 'en')).toBe('in 3 hours');
  });
});
