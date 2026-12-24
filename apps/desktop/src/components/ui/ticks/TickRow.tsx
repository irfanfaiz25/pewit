import { litCount, rowPath } from './geometry';
import type { TickTone } from './TickDial';

interface TickRowProps {
  /** How many ticks the row has. */
  count: number;
  /** How much is lit, 0 to 1. */
  share: number;
  tone?: TickTone;
  /** Height in px. The row is as wide as its box; the ticks keep their thickness. */
  height?: number;
  className?: string;
}

/** The distance between two ticks, in the drawing's own units (the row is stretched to its box). */
const STEP = 6;

/** A row of ticks as wide as its box: the lit ones say how much. Decorative; the words beside it say it. */
export function TickRow({
  count,
  share,
  tone = 'paper',
  height = 15,
  className = '',
}: TickRowProps) {
  const lit = litCount(count, share);
  const [top, bottom] = [1, height - 1];
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${count * STEP} ${height}`}
      preserveAspectRatio="none"
      className={`ticks ticks-row block w-full ${className}`}
      style={{ height }}
    >
      <path className="tick-rest" d={rowPath(lit, count, STEP, top, bottom)} />
      <path
        className="tick-lit tick-sweep-along"
        data-tone={tone}
        data-lit={lit}
        d={rowPath(0, lit, STEP, top, bottom)}
      />
    </svg>
  );
}
