import { describe, expect, it } from 'vitest';
import { draftOf, isComplete, newDraft, sameDraft, withRepeat, type ReminderDraft } from './draft';
import { reminder } from './testing';

const base: ReminderDraft = { date: '2026-12-16', time: '09:00', repeat: 'none', repeatDays: 0 };

describe('newDraft', () => {
  it('starts from the due date and time of the todo', () => {
    expect(
      newDraft({ date: '2026-12-16', time: '08:10' }, { date: '2026-12-20', time: '14:30' }),
    ).toEqual({
      ...base,
      date: '2026-12-20',
      time: '14:30',
    });
  });

  it('uses 09:00 when the todo has a day and no time', () => {
    expect(
      newDraft({ date: '2026-12-16', time: '08:10' }, { date: '2026-12-20', time: null }),
    ).toEqual({
      ...base,
      date: '2026-12-20',
    });
  });

  it('is the next full hour today, or tomorrow morning late at night', () => {
    expect(newDraft({ date: '2026-12-16', time: '08:10' })).toEqual({ ...base, time: '09:00' });
    expect(newDraft({ date: '2026-12-16', time: '13:59' })).toEqual({ ...base, time: '14:00' });
    expect(newDraft({ date: '2026-12-31', time: '23:30' })).toEqual({
      ...base,
      date: '2027-01-01',
      time: '09:00',
    });
  });
});

describe('isComplete and sameDraft', () => {
  it('needs a date, a time, and a day for a weekly repeat', () => {
    expect(isComplete(base)).toBe(true);
    expect(isComplete({ ...base, date: '' })).toBe(false);
    expect(isComplete({ ...base, time: '' })).toBe(false);
    expect(isComplete({ ...base, repeat: 'weekly', repeatDays: 0 })).toBe(false);
    expect(isComplete({ ...base, repeat: 'weekly', repeatDays: 4 })).toBe(true);
  });

  it('compares every field, and reads a reminder', () => {
    const r = reminder({ repeat: 'weekly', repeatDays: 5 });
    expect(sameDraft(draftOf(r), draftOf(r))).toBe(true);
    expect(sameDraft(draftOf(r), { ...draftOf(r), repeatDays: 1 })).toBe(false);
    expect(draftOf(r)).toEqual({
      date: '2026-12-17',
      time: '09:00',
      repeat: 'weekly',
      repeatDays: 5,
    });
  });
});

describe('withRepeat', () => {
  it('drops the days when the repeat is not weekly', () => {
    expect(withRepeat({ ...base, repeat: 'weekly', repeatDays: 5 }, 'daily')).toEqual({
      ...base,
      repeat: 'daily',
    });
  });

  it('starts a weekly repeat on the weekday of the date, so the first one is not skipped', () => {
    // 16 December 2026 is a Wednesday (bit 2), 20 December a Sunday (bit 6).
    expect(withRepeat(base, 'weekly').repeatDays).toBe(4);
    expect(withRepeat({ ...base, date: '2026-12-20' }, 'weekly').repeatDays).toBe(64);
  });

  it('keeps the days that were chosen', () => {
    expect(withRepeat({ ...base, repeat: 'weekdays', repeatDays: 3 }, 'weekly').repeatDays).toBe(3);
  });
});
