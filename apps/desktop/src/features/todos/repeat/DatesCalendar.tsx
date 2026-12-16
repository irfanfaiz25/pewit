import { useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { weekdayNames } from '@/features/reminders/WeekdayPicker';
import { toggleDate } from './repeatDraft';

interface DatesCalendarProps {
  /** Chosen dates, `YYYY-MM-DD`, sorted. */
  dates: readonly string[];
  onChange: (dates: string[]) => void;
  /** `YYYY-MM-DD`; earlier days cannot be chosen. */
  today: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** Monday = 0 … Sunday = 6, for the first day of the month. */
function firstWeekday(year: number, month: number): number {
  return (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
}

function parts(date: string): { year: number; month: number; day: number } {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  return { year, month: month - 1, day };
}

/** The date `days` away (UTC arithmetic: no time zone can shift a calendar day). */
function plusDays(date: string, days: number): string {
  const { year, month, day } = parts(date);
  const moved = new Date(Date.UTC(year, month, day + days));
  return iso(moved.getUTCFullYear(), moved.getUTCMonth(), moved.getUTCDate());
}

/**
 * A month of days to pick several dates from (a repeat "on chosen dates", D-072). One Tab stop:
 * the arrows move a day or a week, Page Up and Page Down a month, Enter or Space picks the day.
 */
export function DatesCalendar({ dates, onChange, today }: DatesCalendarProps) {
  const { t, i18n } = useTranslation();
  const [focus, setFocus] = useState(() => dates.find((date) => date >= today) ?? today);
  const grid = useRef<HTMLDivElement>(null);
  const { year, month } = parts(focus);
  const monthName = new Intl.DateTimeFormat(i18n.language, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month, 1)));
  const long = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'full', timeZone: 'UTC' });
  const narrow = weekdayNames(i18n.language, 'narrow');

  const moveTo = (date: string) => {
    setFocus(date);
    // The button of that day is drawn on the next render; focus it then.
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)?.focus(),
    );
  };
  const shiftMonth = (by: number) => {
    const target = new Date(Date.UTC(year, month + by, 1));
    const y = target.getUTCFullYear();
    const m = target.getUTCMonth();
    return iso(y, m, Math.min(parts(focus).day, daysIn(y, m)));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step: Record<string, () => string> = {
      ArrowLeft: () => plusDays(focus, -1),
      ArrowRight: () => plusDays(focus, 1),
      ArrowUp: () => plusDays(focus, -7),
      ArrowDown: () => plusDays(focus, 7),
      PageUp: () => shiftMonth(-1),
      PageDown: () => shiftMonth(1),
    };
    const next = step[event.key];
    if (!next) return;
    event.preventDefault();
    const target = next();
    // A past day that is not chosen is disabled and cannot take focus; stay put.
    if (target < today && !dates.includes(target)) return;
    moveTo(target);
  };

  const blanks = firstWeekday(year, month);
  const count = daysIn(year, month);
  return (
    <div className="flex w-fit flex-col gap-1">
      <div className="flex items-center justify-between">
        <IconButton
          icon="chevronLeft"
          size="sm"
          label={t('todos.repeat.previousMonth')}
          onClick={() => setFocus(shiftMonth(-1))}
        />
        <span aria-live="polite" className="text-ink text-[12px] font-semibold">
          {monthName}
        </span>
        <IconButton
          icon="chevronRight"
          size="sm"
          label={t('todos.repeat.nextMonth')}
          onClick={() => setFocus(shiftMonth(1))}
        />
      </div>
      <div
        ref={grid}
        role="group"
        aria-label={t('todos.repeat.datesLabel')}
        className="grid grid-cols-7 gap-0.5"
      >
        {narrow.map((name, index) => (
          <span
            key={`head-${index}`}
            aria-hidden="true"
            className="text-ink-3 text-center text-[10px]"
          >
            {name}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, index) => (
          <span key={`blank-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length: count }, (_, index) => {
          const date = iso(year, month, index + 1);
          const chosen = dates.includes(date);
          const past = date < today;
          return (
            <button
              key={date}
              type="button"
              data-date={date}
              tabIndex={date === focus ? 0 : -1}
              disabled={past && !chosen}
              aria-pressed={chosen}
              aria-label={long.format(new Date(Date.UTC(year, month, index + 1)))}
              onFocus={() => setFocus(date)}
              onKeyDown={onKeyDown}
              onClick={() => onChange(toggleDate(dates, date))}
              className={`h-6 w-6 rounded-full text-[11px] tabular-nums disabled:opacity-30 ${
                chosen
                  ? 'bg-clay font-semibold text-white'
                  : `hover:bg-sunken ${date === today ? 'text-clay-text font-semibold' : 'text-ink'}`
              }`}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
      <p className="text-ink-2 font-mono text-[10px]">
        {t('todos.repeat.chosen', { count: dates.length })}
      </p>
    </div>
  );
}
