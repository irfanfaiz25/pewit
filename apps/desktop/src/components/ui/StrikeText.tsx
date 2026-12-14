import type { ReactNode } from 'react';

interface StrikeTextProps {
  done: boolean;
  children: ReactNode;
}

/** Text whose strikethrough draws from left to right when `done` turns on (and back). */
export function StrikeText({ done, children }: StrikeTextProps) {
  return (
    <span className="strike" data-done={done}>
      {children}
    </span>
  );
}
