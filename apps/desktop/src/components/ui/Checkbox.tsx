import { useState } from 'react';

interface CheckboxProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name; the visible label lives next to the checkbox. */
  label: string;
  /** The id of a sentence that says more. */
  describedBy?: string;
  disabled?: boolean;
  tabIndex?: number;
}

/**
 * Round-cornered checkbox with a light check animation: the fill pops in, the tick draws itself
 * and a single ring pings outward. Everything is transform, opacity or a stroke offset, and it
 * collapses to instant with Reduce Motion (see index.css).
 */
export function Checkbox({
  checked,
  onChange,
  label,
  describedBy,
  disabled = false,
  tabIndex,
}: CheckboxProps) {
  const [ping, setPing] = useState(false);

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      tabIndex={tabIndex}
      onClick={() => {
        if (!checked) setPing(true);
        onChange(!checked);
      }}
      style={{ transition: 'transform 120ms ease-out, border-color 160ms ease-out' }}
      className={`relative grid h-[18px] w-[18px] shrink-0 place-items-center rounded-sm border-[1.5px] active:scale-90 disabled:opacity-40 ${
        checked ? 'border-clay' : 'border-ink-2'
      }`}
    >
      <span
        aria-hidden="true"
        className="bg-clay absolute inset-0 rounded-[3px]"
        style={{
          transform: checked ? 'scale(1)' : 'scale(0.4)',
          opacity: checked ? 1 : 0,
          transition: 'transform var(--motion-pop), opacity 120ms ease-out',
        }}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="text-on-clay relative h-3 w-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          d="M5 12.5l4.5 4.5L19 7"
          pathLength={1}
          strokeDasharray={1}
          style={{
            strokeDashoffset: checked ? 0 : 1,
            transition: `stroke-dashoffset 200ms var(--ease-out) ${checked ? '70ms' : '0ms'}`,
          }}
        />
      </svg>
      {ping && (
        <span
          aria-hidden="true"
          className="check-ping border-clay absolute inset-0 rounded-sm border-2"
          onAnimationEnd={() => setPing(false)}
        />
      )}
    </button>
  );
}
