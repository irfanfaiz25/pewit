import type { ReactNode } from 'react';

/** A keyboard key or shortcut shown as a small mono chip, for example `↵` or `⌘1`. */
export function KeyHint({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={`bg-sunken text-ink-2 rounded px-1.5 font-mono text-[11px] ${className}`}>
      {children}
    </kbd>
  );
}
