import type { ReactNode } from 'react';

/** A setting with a few choices: its name and hint, then the choices on a row of their own. */
export function ChoiceRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="text-[14px] font-medium">{label}</p>
        <p className="text-ink-2 text-[12px]">{hint}</p>
      </div>
      {children}
    </div>
  );
}
