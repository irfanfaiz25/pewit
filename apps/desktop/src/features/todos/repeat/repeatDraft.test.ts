import { describe, expect, it } from 'vitest';
import {
  repeatDraftOf,
  isRepeatComplete,
  parseMonthDays,
  ruleOf,
  sameRule,
  toggleDate,
  weekdayBit,
} from './repeatDraft';

describe('repeatDraft', () => {
  it('starts from the todo’s date: its weekday and its day of the month', () => {
    // 2026-12-21 is a Monday.
    const draft = repeatDraftOf(null, '2026-12-21');
    expect(draft.kind).toBe('none');
    expect(draft.weekDays).toBe(1);
    expect(draft.monthDays).toEqual([21]);
    expect(weekdayBit('2026-12-27')).toBe(1 << 6);
    expect(ruleOf({ ...draft, kind: 'weekly' })).toEqual({
      kind: 'weekly',
      days: 1,
      start: '2026-12-21',
      end: null,
    });
  });

  it('reads a rule back, and gives the same rule again', () => {
    const rules = [
      { kind: 'dates', dates: ['2027-01-01', '2027-01-04', '2027-01-08'] },
      { kind: 'weekly', days: 9, start: '2027-01-04', end: { after: 6 } },
      { kind: 'monthly', days: [1, 31], start: '2027-01-01', end: { on: '2027-06-30' } },
    ] as const;
    for (const rule of rules) {
      const back = ruleOf(repeatDraftOf(structuredClone(rule) as never, '2026-12-16'));
      expect(sameRule(back, rule as never)).toBe(true);
    }
    expect(ruleOf(repeatDraftOf(null, '2026-12-16'))).toBeNull();
  });

  it('is complete only with a day, a date and a sensible end', () => {
    const weekly = { ...repeatDraftOf(null, '2027-01-04'), kind: 'weekly' as const };
    expect(isRepeatComplete(weekly)).toBe(true);
    expect(isRepeatComplete({ ...weekly, weekDays: 0 })).toBe(false);
    expect(isRepeatComplete({ ...weekly, end: 'after', endAfter: 0 })).toBe(false);
    expect(isRepeatComplete({ ...weekly, end: 'after', endAfter: 1000 })).toBe(false);
    expect(isRepeatComplete({ ...weekly, end: 'on', endOn: '' })).toBe(false);
    expect(isRepeatComplete({ ...weekly, end: 'on', endOn: '2027-01-01' })).toBe(false);
    expect(isRepeatComplete({ ...weekly, end: 'on', endOn: '2027-02-01' })).toBe(true);
    expect(isRepeatComplete({ ...weekly, kind: 'dates', dates: [] })).toBe(false);
  });

  it('toggles chosen dates in order and reads days of the month', () => {
    expect(toggleDate(['2027-01-08'], '2027-01-01')).toEqual(['2027-01-01', '2027-01-08']);
    expect(toggleDate(['2027-01-01', '2027-01-08'], '2027-01-01')).toEqual(['2027-01-08']);
    expect(parseMonthDays('15, 1;31 0 32 x 1')).toEqual([1, 15, 31]);
  });
});
