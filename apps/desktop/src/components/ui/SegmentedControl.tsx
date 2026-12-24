import type { ReactNode } from 'react';

interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  renderOption: (option: T) => ReactNode;
  /** The accessible name of an option, when what it shows is not all of it (a label and a count). */
  optionLabel?: (option: T) => string;
  /** Stretch the options over the whole width, each by the length of its label; none leaves the box. */
  fill?: boolean;
}

/** A row of mutually exclusive options (theme, language, todo view). Each is a toggle button. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  renderOption,
  optionLabel,
  fill = false,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`bg-sunken border-line flex gap-0.5 rounded-md border p-0.5 ${fill ? '' : 'w-fit'}`}
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          aria-label={optionLabel?.(option)}
          onClick={() => onChange(option)}
          className={`h-7 rounded-sm text-[12px] font-medium whitespace-nowrap transition-colors ${
            fill ? 'min-w-0 flex-auto px-1.5' : 'px-3'
          } ${option === value ? 'bg-raised text-ink shadow-sm' : 'text-ink-2 hover:text-ink'}`}
        >
          {renderOption(option)}
        </button>
      ))}
    </div>
  );
}
