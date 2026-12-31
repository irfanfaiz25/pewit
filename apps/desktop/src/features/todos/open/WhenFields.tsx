import { useState } from 'react';

const FIELD =
  'bg-sunken text-ink border-line focus-visible:border-clay h-7 rounded-md border px-2 text-[12px] outline-none disabled:opacity-40';

/** A year is typed one digit at a time, and 0002 is a date too: nothing before this is meant. */
const FIRST_DAY = '1970-01-01';
export const isMeant = (date: string): boolean => date >= FIRST_DAY;

interface WhenFieldProps {
  kind: 'date' | 'time';
  /** What stands before the field, and its name. */
  label: string;
  name: string;
  value: string;
  disabled?: boolean;
  /** Only whole dates and times; an emptied time is one too, an emptied date is not (there is a choice for that). */
  onChange: (value: string) => void;
}

/** A date or a time in a popover. What is half typed stays in the field. */
export function WhenField({ kind, label, name, value, disabled, onChange }: WhenFieldProps) {
  const [typed, setTyped] = useState(value);
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setTyped(value);
  }
  return (
    <label className="flex min-h-9 shrink-0 items-center justify-between gap-3 px-2.5 text-[13px]">
      {label}
      <input
        type={kind}
        value={typed}
        disabled={disabled}
        aria-label={name}
        onChange={(event) => {
          const next = event.target.value;
          setTyped(next);
          if (kind === 'time' || isMeant(next)) onChange(next);
        }}
        className={FIELD}
      />
    </label>
  );
}
