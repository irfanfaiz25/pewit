import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { WEEKDAY_BITS } from './draft';

/** A short name of each weekday, Monday first, in the language of the app (no strings to translate). */
export function weekdayNames(language: string, style: 'narrow' | 'long'): string[] {
  const format = new Intl.DateTimeFormat(language, { weekday: style, timeZone: 'UTC' });
  // 1 January 2024 was a Monday.
  return WEEKDAY_BITS.map((_, index) => format.format(new Date(Date.UTC(2024, 0, 1 + index))));
}

interface WeekdayPickerProps {
  /** Days of the week as a bit mask, Monday is bit 0. */
  days: number;
  onChange: (days: number) => void;
  /** The name of the group, for screen readers. */
  label: string;
}

/** Seven round toggles, Monday first: the days a reminder or a repeating todo falls on. */
export function WeekdayPicker({ days, onChange, label }: WeekdayPickerProps) {
  const { i18n } = useTranslation();
  const id = useId();
  const narrow = weekdayNames(i18n.language, 'narrow');
  const long = weekdayNames(i18n.language, 'long');
  return (
    <div role="group" aria-labelledby={id} className="flex items-center gap-1.5">
      <span id={id} className="sr-only">
        {label}
      </span>
      {WEEKDAY_BITS.map((bit, index) => {
        const on = (days & bit) !== 0;
        return (
          <button
            key={bit}
            type="button"
            aria-pressed={on}
            aria-label={long[index]}
            title={long[index]}
            onClick={() => onChange(days ^ bit)}
            className={`h-6 w-6 rounded-full text-[11px] font-semibold ${
              on ? 'bg-clay text-white' : 'bg-sunken text-ink-2 hover:text-ink'
            }`}
          >
            {narrow[index]}
          </button>
        );
      })}
    </div>
  );
}
