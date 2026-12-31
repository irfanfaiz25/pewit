import type { Todo } from '@/lib/ipc/data';

/** `YYYY-MM-DD` of a Date in the user's time zone. */
export function localDate(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** `HH:MM` of a Date in the user's time zone. */
export function localTime(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to` (both `YYYY-MM-DD`); DST-proof because both are read as UTC. */
function daysBetween(from: string, to: string): number {
  const parse = (value: string) => {
    const [year = 0, month = 1, day = 1] = value.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((parse(to) - parse(from)) / DAY_MS);
}

/**
 * Making an `Intl` formatter is slow (tens of microseconds), and a list of thousands of todos asks
 * for the same few formatters thousands of times. One is made per language and shape, and kept.
 */
const formatters = new Map<string, Intl.DateTimeFormat | Intl.RelativeTimeFormat>();

function formatter<T extends Intl.DateTimeFormat | Intl.RelativeTimeFormat>(
  key: string,
  make: () => T,
): T {
  let found = formatters.get(key);
  if (!found) {
    found = make();
    formatters.set(key, found);
  }
  return found as T;
}

const dateFormat = (language: string, shape: 'weekday' | 'day' | 'time') =>
  formatter(`${language}|${shape}`, () => {
    const options: Intl.DateTimeFormatOptions =
      shape === 'weekday'
        ? { weekday: 'short', timeZone: 'UTC' }
        : shape === 'day'
          ? { day: 'numeric', month: 'short', timeZone: 'UTC' }
          : { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' };
    return new Intl.DateTimeFormat(language, options);
  });

const relativeFormat = (language: string) =>
  formatter(
    `${language}|relative`,
    () => new Intl.RelativeTimeFormat(language, { numeric: 'auto' }),
  );

export interface DueLabel {
  text: string;
  /** True when the due date or time has passed and the todo is still open. */
  overdue: boolean;
}

/** The moment "now" for labels: the user's local date and time. */
export interface LocalNow {
  date: string;
  time: string;
}

export function currentLocalNow(date: Date = new Date()): LocalNow {
  return { date: localDate(date), time: localTime(date) };
}

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/**
 * A short, localized label for a due date and time: "Today 9:00 AM", "Besok", "Fri", "17 Dec".
 * Words like today and tomorrow come from `Intl`, so there are no strings to translate.
 */
export function formatDue(
  dueDate: string | null,
  dueTime: string | null,
  now: LocalNow,
  language: string,
): DueLabel | null {
  if (!dueDate) return null;
  const ahead = daysBetween(now.date, dueDate);

  let day: string;
  if (ahead >= -1 && ahead <= 1) {
    day = capitalize(relativeFormat(language).format(ahead, 'day'));
  } else if (ahead > 1 && ahead < 7) {
    const [year = 0, month = 1, d = 1] = dueDate.split('-').map(Number);
    day = capitalize(
      dateFormat(language, 'weekday').format(new Date(Date.UTC(year, month - 1, d))),
    );
  } else {
    const [year = 0, month = 1, d = 1] = dueDate.split('-').map(Number);
    day = dateFormat(language, 'day').format(new Date(Date.UTC(year, month - 1, d)));
  }

  let text = day;
  if (dueTime) {
    const [hour = 0, minute = 0] = dueTime.split(':').map(Number);
    text += ` ${dateFormat(language, 'time').format(new Date(Date.UTC(2000, 0, 1, hour, minute)))}`;
  }
  const overdue = ahead < 0 || (ahead === 0 && dueTime !== null && dueTime < now.time);
  return { text, overdue };
}

/** The day a word like "Tomorrow" stands for, short: "Fri" when it is close, else "4 Jan". */
export function dayHint(date: string, now: LocalNow, language: string): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const near = daysBetween(now.date, date) < 3;
  return dateFormat(language, near ? 'weekday' : 'day').format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/** A time of day (`HH:MM`) in the user's language: "9:00 AM" or "09.00". */
export function formatTime(time: string, language: string): string {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return dateFormat(language, 'time').format(new Date(Date.UTC(2000, 0, 1, hour, minute)));
}

/** How long a completed todo stays in the list before it is tucked away. */
export const DONE_VISIBLE_MS = 24 * 60 * 60 * 1000;

/** Open todos, plus the ones completed in the last day (so a checked item does not vanish at once). */
export function visibleTodos(todos: Todo[], nowMs: number): Todo[] {
  return todos.filter((todo) => todo.doneAt === null || nowMs - todo.doneAt < DONE_VISIBLE_MS);
}

/** The next open todo due today that has a time that has not passed yet (for the peek strip). */
export function nextDueToday(todos: Todo[], now: LocalNow): Todo | null {
  const upcoming = todos
    .filter(
      (todo) =>
        todo.doneAt === null &&
        todo.dueDate === now.date &&
        todo.dueTime !== null &&
        todo.dueTime >= now.time,
    )
    .sort((a, b) => (a.dueTime ?? '').localeCompare(b.dueTime ?? ''));
  return upcoming[0] ?? null;
}
