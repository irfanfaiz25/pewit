import type { NowRow } from '@/lib/ipc/now';

/**
 * How long an agent has been working (D-133), as pure rules. The logs do not say when a turn began, so Pewit notes when
 * it first saw a session working: a run is one stretch of "working" whose gaps are shorter than `RUN_GAP_MS` (a tool
 * call, a pause between two answers). A session already working when Pewit opened has no known start, so it shows
 * no clock rather than a wrong one.
 */
export interface Run {
  /** When the run was first seen working. */
  since: number;
  /** The last look that saw it working. */
  last: number;
}

export type Runs = ReadonlyMap<string, Run>;

/** A session that did not work for this long starts a new run when it works again. */
export const RUN_GAP_MS = 60_000;
/** Runs not seen working for this long are forgotten. */
export const RUN_KEEP_MS = 30 * 60_000;

/**
 * The runs after a look at the rows. `known` is false for the very first look (agents already there have no known
 * start); later, a session that is working and has no run begins one now.
 */
export function trackRuns(
  runs: Runs,
  rows: NowRow[],
  now: number,
  known: boolean,
): Map<string, Run> {
  const next = new Map([...runs].filter(([, run]) => now - run.last < RUN_KEEP_MS));
  for (const row of rows) {
    if (row.kind !== 'agent_working') continue;
    const run = next.get(row.id);
    if (run && now - run.last <= RUN_GAP_MS) next.set(row.id, { since: run.since, last: now });
    else if (known || run) next.set(row.id, { since: now, last: now });
  }
  return next;
}

/** How long a session has worked in its current run, or null when it is not working or its start is unknown. */
export function elapsedOf(runs: Runs, row: NowRow, now: number): number | null {
  if (row.kind !== 'agent_working') return null;
  const run = runs.get(row.id);
  return run ? Math.max(0, now - run.since) : null;
}
