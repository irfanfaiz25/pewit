import type { ReactNode } from 'react';
import { Switch } from '@/components/ui/Switch';

/** How a small select or button looks in these settings. */
export const FIELD = 'border-line bg-raised h-7 shrink-0 rounded-md border px-2 text-[12px]';

/** A setting that is on or off, with what it does. */
export function Choice({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <h4 className="text-[14px] font-medium">{label}</h4>
        <p className="text-ink-2 text-[12px]">{hint}</p>
      </div>
      <Switch label={label} checked={checked} onChange={onChange} />
    </div>
  );
}

/** A line of a group: what it is, and its control beside it. */
export function Line({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-[13px]">{label}</p>
        {hint && <p className="text-ink-2 text-[12px]">{hint}</p>}
      </div>
      {children}
    </div>
  );
}
