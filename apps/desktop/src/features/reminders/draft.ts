import type { DataApi, Reminder, ReminderTarget, RepeatKind } from '@/lib/ipc/data';
import type { LocalNow } from '@/features/todos/due';

/** What the user edits about a reminder: when it fires and how it repeats. */
export interface ReminderDraft {
  /** `YYYY-MM-DD`. */
  date: string;
  /** `HH:MM`. */
  time: string;
  repeat: RepeatKind;
  /** Days of a weekly repeat: bit 0 is Monday, bit 6 is Sunday; 0 for the other repeats. */
  repeatDays: number;
}

export const REPEATS: readonly RepeatKind[] = ['none', 'daily', 'weekdays', 'weekly'];

/** Monday first, as in the bit mask. */
export const WEEKDAY_BITS = [1, 2, 4, 8, 16, 32, 64] as const;

/** The time of a reminder that has a day and no time. */
const MORNING = '09:00';

export const draftOf = (reminder: Reminder): ReminderDraft => ({
  date: reminder.date,
  time: reminder.time,
  repeat: reminder.repeat,
  repeatDays: reminder.repeatDays,
});

const addDay = (date: string): string => {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return next.toISOString().slice(0, 10);
};

/**
 * The starting point of a new reminder: the due date and time of the todo when it has them, its day
 * at 09:00 when it has only a day, otherwise the next full hour (or tomorrow morning late at night).
 */
export function newDraft(
  now: LocalNow,
  due?: { date: string | null; time: string | null },
): ReminderDraft {
  const base = { repeat: 'none', repeatDays: 0 } as const;
  if (due?.date) return { ...base, date: due.date, time: due.time ?? MORNING };
  const hour = Number(now.time.slice(0, 2)) + 1;
  if (hour > 23) return { ...base, date: addDay(now.date), time: MORNING };
  return { ...base, date: now.date, time: `${String(hour).padStart(2, '0')}:00` };
}

/** A weekly repeat needs at least one day; every draft needs a date and a time. */
export function isComplete(draft: ReminderDraft): boolean {
  if (!draft.date || !draft.time) return false;
  return draft.repeat !== 'weekly' || draft.repeatDays > 0;
}

export const sameDraft = (a: ReminderDraft, b: ReminderDraft): boolean =>
  a.date === b.date && a.time === b.time && a.repeat === b.repeat && a.repeatDays === b.repeatDays;

/** Makes the reminder of a todo or note match the draft (`null` = none). */
export async function storeReminder(
  api: DataApi,
  target: ReminderTarget,
  draft: ReminderDraft | null,
): Promise<void> {
  // The truth, not the list on screen: it may be a moment behind.
  const current = (await api.remindersList(target))[0];
  if (!draft) {
    if (current) await api.remindersDelete(current.id);
  } else if (!current) await api.remindersCreate({ target, ...draft });
  else if (!sameDraft(draftOf(current), draft)) await api.remindersUpdate(current.id, draft);
}

/** Changing the repeat keeps the chosen days only for a weekly one (and gives it a day to start). */
export function withRepeat(draft: ReminderDraft, repeat: RepeatKind): ReminderDraft {
  if (repeat !== 'weekly') return { ...draft, repeat, repeatDays: 0 };
  if (draft.repeatDays > 0) return { ...draft, repeat };
  // Start with the weekday of the date, so the first reminder is not skipped.
  const [year = 0, month = 1, day = 1] = draft.date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0 = Sunday
  const index = (weekday + 6) % 7;
  return { ...draft, repeat, repeatDays: WEEKDAY_BITS[index] ?? 1 };
}
