import type { SeriesRule } from '@/lib/ipc/data';

/**
 * The Repeat row of the todo editor while it is being changed (D-072): one shape for every kind,
 * so switching kinds keeps what was chosen in the others. `ruleOf` turns it into the rule the
 * backend checks again.
 */
export interface RepeatDraft {
  kind: 'none' | 'weekly' | 'monthly' | 'dates';
  /** Days of the week, Monday is bit 0. */
  weekDays: number;
  /** Days of the month, 1 to 31. */
  monthDays: number[];
  /** Chosen dates, `YYYY-MM-DD`, sorted. */
  dates: string[];
  end: 'never' | 'on' | 'after';
  endOn: string;
  endAfter: number;
  /** Where a weekly or monthly rule starts counting (kept from the rule, or the todo's date). */
  start: string;
}

export const REPEAT_KINDS: readonly RepeatDraft['kind'][] = ['none', 'weekly', 'monthly', 'dates'];
export const MAX_COUNT = 999;
export const MAX_DATES = 366;

/** Monday = bit 0 … Sunday = bit 6, from a `YYYY-MM-DD` date. */
export function weekdayBit(date: string): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  // getUTCDay: Sunday = 0; the rule counts from Monday.
  const sundayFirst = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return 1 << ((sundayFirst + 6) % 7);
}

function dayOfMonth(date: string): number {
  return Number(date.slice(8, 10)) || 1;
}

/**
 * The draft for a rule, or for a todo that does not repeat yet: its own date (or today) gives the
 * weekday and the day of the month to start from, so picking "Every week" is one click.
 */
export function repeatDraftOf(rule: SeriesRule | null, from: string): RepeatDraft {
  const base: RepeatDraft = {
    kind: 'none',
    weekDays: weekdayBit(from),
    monthDays: [dayOfMonth(from)],
    dates: [from],
    end: 'never',
    endOn: '',
    endAfter: 3,
    start: from,
  };
  if (!rule) return base;
  switch (rule.kind) {
    case 'dates':
      return { ...base, kind: 'dates', dates: [...rule.dates] };
    case 'weekly':
    case 'monthly': {
      const end = rule.end;
      const ending =
        end === null
          ? {}
          : 'on' in end
            ? { end: 'on' as const, endOn: end.on }
            : { end: 'after' as const, endAfter: end.after };
      return rule.kind === 'weekly'
        ? { ...base, kind: 'weekly', weekDays: rule.days, start: rule.start, ...ending }
        : { ...base, kind: 'monthly', monthDays: [...rule.days], start: rule.start, ...ending };
    }
  }
}

/** Whether the draft can be saved: a day, a date, a sensible end. */
export function isRepeatComplete(draft: RepeatDraft): boolean {
  switch (draft.kind) {
    case 'none':
      return true;
    case 'dates':
      return draft.dates.length > 0 && draft.dates.length <= MAX_DATES;
    case 'weekly':
    case 'monthly': {
      const days = draft.kind === 'weekly' ? draft.weekDays > 0 : draft.monthDays.length > 0;
      const end =
        draft.end === 'never' ||
        (draft.end === 'on' && draft.endOn !== '' && draft.endOn >= draft.start) ||
        (draft.end === 'after' &&
          Number.isInteger(draft.endAfter) &&
          draft.endAfter >= 1 &&
          draft.endAfter <= MAX_COUNT);
      return days && end;
    }
  }
}

/** The rule of a complete draft (`null` = does not repeat). */
export function ruleOf(draft: RepeatDraft): SeriesRule | null {
  const end =
    draft.end === 'on'
      ? { on: draft.endOn }
      : draft.end === 'after'
        ? { after: draft.endAfter }
        : null;
  switch (draft.kind) {
    case 'none':
      return null;
    case 'dates':
      return { kind: 'dates', dates: [...new Set(draft.dates)].sort() };
    case 'weekly':
      return { kind: 'weekly', days: draft.weekDays, start: draft.start, end };
    case 'monthly':
      return {
        kind: 'monthly',
        days: [...new Set(draft.monthDays)].sort((a, b) => a - b),
        start: draft.start,
        end,
      };
  }
}

/** Whether two rules mean the same (the editor only saves a rule that changed). */
export function sameRule(a: SeriesRule | null, b: SeriesRule | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Adds or removes one chosen date, keeping the list sorted. */
export function toggleDate(dates: readonly string[], date: string): string[] {
  return dates.includes(date) ? dates.filter((item) => item !== date) : [...dates, date].sort();
}

/** Reads "1, 15, 31" into days of the month; anything else is left out. */
export function parseMonthDays(text: string): number[] {
  const days = text
    .split(/[\s,;]+/)
    .map((part) => Number(part))
    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 31);
  return [...new Set(days)].sort((a, b) => a - b);
}
