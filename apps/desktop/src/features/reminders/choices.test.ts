import { describe, expect, it } from 'vitest';
import { reminderChoices } from './choices';

const now = { date: '2026-12-31', time: '08:00' };
const at = (date: string, time: string) =>
  reminderChoices({ date, time }, now).map(
    (one) => `${one.word} ${one.date} ${one.time}${one.past ? ' past' : ''}`,
  );

describe('reminderChoices', () => {
  it('counts back from the time, over midnight and the turn of the year', () => {
    expect(at('2027-01-01', '00:15')).toEqual([
      'atTime 2027-01-01 00:15',
      'halfHour 2026-12-31 23:45',
      'hour 2026-12-31 23:15',
      'dayBefore 2026-12-31 00:15 past',
    ]);
  });

  it('takes the morning for a day without a time', () => {
    expect(at('2027-01-01', '')).toEqual([
      'onTheDay 2027-01-01 09:00',
      'dayBefore 2026-12-31 09:00',
    ]);
  });

  it('marks what would ring at once, this minute too', () => {
    expect(at('2026-12-31', '08:30')).toEqual([
      'atTime 2026-12-31 08:30',
      'halfHour 2026-12-31 08:00 past',
      'hour 2026-12-31 07:30 past',
      'dayBefore 2026-12-30 08:30 past',
    ]);
  });

  it('has nothing to count from without a date', () => {
    expect(at('', '')).toEqual([]);
  });
});
