import type { Cut } from '@/lib/ipc/findings';

/** What stays of a recording (D-214). Pure. */

/** The least that stays; the same as in Rust. */
export const MIN_MS = 1000;

export type Side = 'from' | 'to';

export const wholeOf = (ms: number): Cut => ({ fromMs: 0, toMs: ms });
export const isWhole = (cut: Cut, ms: number) => cut.fromMs <= 0 && cut.toMs >= ms;
export const msOf = (cut: Cut) => cut.toMs - cut.fromMs;

/** Moves one end, no further than the recording goes and never so close that too little is left. */
export function movedEnd(cut: Cut, ms: number, side: Side, to: number): Cut {
  const least = Math.min(MIN_MS, ms);
  const at = Math.round(to);
  return side === 'from'
    ? { ...cut, fromMs: Math.max(0, Math.min(at, cut.toMs - least)) }
    : { ...cut, toMs: Math.min(ms, Math.max(at, cut.fromMs + least)) };
}
