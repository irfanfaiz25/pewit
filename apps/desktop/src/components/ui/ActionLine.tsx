import type { ReactNode } from 'react';

interface ActionLineProps {
  /** What happened, or what is offered. */
  children: ReactNode;
  /** The answers to it, first the most likely one. */
  actions: readonly { label: string; onSelect: () => void }[];
  /** Said to screen readers when it appears (an undo); an offer that is always there is not. */
  announce?: boolean;
  className?: string;
}

/** One line with something to answer: "Deleted “x”. Undo", or "3 todos are overdue. Move to today". */
export function ActionLine({
  children,
  actions,
  announce = true,
  className = 'mt-2',
}: ActionLineProps) {
  return (
    <div
      role={announce ? 'status' : undefined}
      className={`bg-card text-ink-2 flex h-9 shrink-0 items-center gap-3 rounded-xl px-3.5 text-[12px] ${className}`}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          onClick={action.onSelect}
          className="text-clay-text h-6 shrink-0 font-semibold"
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
