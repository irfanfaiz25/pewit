import { useCallback, useEffect, useState } from 'react';
import type { NowRow } from '@/lib/ipc/now';
import { elapsedOf, trackRuns, type Runs } from './workRuns';

/** How often the clock is redrawn while Home is open and an agent works (ms). */
export const CLOCK_TICK_MS = 1_000;

interface Seen {
  rows: NowRow[];
  runs: Runs;
  /** The first list has been looked at: later, a session that works and has no run begins one now. */
  primed: boolean;
}

/**
 * Remembers when each working agent was first seen (D-133) and answers how long it has worked. It looks at every list
 * (so a run that starts while the panel is closed is timed from its start), but redraws once a second only while
 * `active` (Home is open) and something works. `rows` must keep its identity between reads (it is state): a new
 * list is a new look, which is what keeps a run's gaps honest.
 */
export function useWorkRuns(
  rows: NowRow[],
  ready: boolean,
  active: boolean,
  clock: () => number = Date.now,
): (row: NowRow) => number | null {
  const [seen, setSeen] = useState<Seen>({ rows: [], runs: new Map(), primed: false });
  const [, setTick] = useState(0);
  // A new list is looked at while drawing, so the clock never shows runs older than the list it sits beside.
  if (ready && seen.rows !== rows) {
    setSeen({
      rows,
      runs: trackRuns(seen.runs, rows, clock(), seen.primed),
      primed: true,
    });
  }

  const working = rows.some((row) => row.kind === 'agent_working');
  useEffect(() => {
    if (!active || !working) return;
    const timer = setInterval(() => setTick((n) => n + 1), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, [active, working]);

  return useCallback((row: NowRow) => elapsedOf(seen.runs, row, clock()), [seen.runs, clock]);
}
