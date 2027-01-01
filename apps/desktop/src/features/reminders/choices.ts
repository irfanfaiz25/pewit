import type { LocalNow } from '@/features/todos/due';

export type ReminderWord = 'atTime' | 'halfHour' | 'hour' | 'dayBefore' | 'onTheDay';

export interface ReminderChoice {
  word: ReminderWord;
  date: string;
  time: string;
  /** Its moment has passed, so it would ring at once. */
  past: boolean;
}

/** The time of a reminder about a todo that has a day and no time. */
const MORNING = '09:00';

/** The wall clock `minutes` before a date and time, over midnight and the turn of the year. */
function before(date: string, time: string, minutes: number): { date: string; time: string } {
  // Read as UTC, so a change of the clocks moves nothing.
  const at = new Date(Date.parse(`${date}T${time}:00Z`) - minutes * 60_000).toISOString();
  return { date: at.slice(0, 10), time: at.slice(11, 16) };
}

/** What a reminder of a todo can be by its name; nothing for a todo without a date. */
export function reminderChoices(
  due: { date: string; time: string },
  now: LocalNow,
): ReminderChoice[] {
  if (!due.date) return [];
  const words: [ReminderWord, number][] = due.time
    ? [
        ['atTime', 0],
        ['halfHour', 30],
        ['hour', 60],
        ['dayBefore', 24 * 60],
      ]
    : [
        ['onTheDay', 0],
        ['dayBefore', 24 * 60],
      ];
  return words.map(([word, minutes]) => {
    const at = before(due.date, due.time || MORNING, minutes);
    return { word, ...at, past: `${at.date} ${at.time}` <= `${now.date} ${now.time}` };
  });
}
